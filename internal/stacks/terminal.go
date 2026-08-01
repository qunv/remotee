package stacks

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

const (
	terminalIdleTimeout = 5 * time.Minute
	terminalMaxDuration = time.Hour
)

type terminalHijacker interface {
	Hijack(context.Context, string, string, url.Values, http.Header, any) (net.Conn, *bufio.Reader, error)
}

type terminalCapabilityInput struct {
	ServiceName string   `json:"serviceName"`
	Command     []string `json:"command"`
}

func (s *Service) createTerminalCapability(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	server, ok, err := s.repository.Server(r.Context(), stack.ServerID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || server.Type != "local" {
		return httpx.BadRequest(platformi18n.Text(r, "stack.terminalLocalOnly"))
	}
	var input terminalCapabilityInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.ServiceName = strings.TrimSpace(input.ServiceName)
	if len(input.Command) == 0 {
		input.Command = []string{"sh"}
	}
	if !resourceNamePattern.MatchString(input.ServiceName) || len(input.Command) > 16 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidTerminal"))
	}
	for _, argument := range input.Command {
		if strings.TrimSpace(argument) == "" || len(argument) > 4096 {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidTerminal"))
		}
	}
	container, err := s.findTaskContainer(r.Context(), ScheduledTask{StackKey: stack.Key, ServiceName: input.ServiceName})
	if err != nil {
		return composeError(r, http.StatusBadGateway, err)
	}
	token, err := platformcrypto.RandomToken(32)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	capability, err := s.repository.CreateTerminalCapability(r.Context(), platformcrypto.SHA256Hex(token), TerminalCapability{
		UserID: principal.ID, StackID: stack.ID, ServerID: stack.ServerID,
		ServiceName: input.ServiceName, ContainerID: container.ID, Command: input.Command,
	})
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.terminal.capability.create", fmt.Sprintf("%d", capability.ID), map[string]any{
		"stackId": stack.ID, "projectId": stack.ProjectID, "environmentId": stack.EnvironmentID,
		"serverId": stack.ServerID, "service": input.ServiceName, "containerId": container.ID,
	})
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"ok": true, "token": token, "websocketPath": "/api/docker/terminal/" + token,
		"expiresAt": capability.ExpiresAt, "serviceName": capability.ServiceName,
	})
}

func (s *Service) terminalWebSocket(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.PathValue("token"))
	if len(token) < 24 || len(token) > 256 || !terminalOriginAllowed(r) {
		httpx.WriteError(w, httpx.Unauthorized("Invalid terminal capability."))
		return
	}
	capability, ok, err := s.repository.ConsumeTerminalCapability(r.Context(), platformcrypto.SHA256Hex(token))
	if err != nil {
		httpx.WriteError(w, httpx.ServiceUnavailable("Terminal capability unavailable.", err))
		return
	}
	if !ok {
		httpx.WriteError(w, httpx.Unauthorized("Terminal capability expired or already used."))
		return
	}
	upgrader := websocket.Upgrader{
		HandshakeTimeout: 10 * time.Second, ReadBufferSize: 32 << 10, WriteBufferSize: 32 << 10,
		CheckOrigin: terminalOriginAllowed,
	}
	websocketConnection, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer websocketConnection.Close()
	if err := s.runTerminalSession(r.Context(), websocketConnection, capability); err != nil {
		s.logger.Warn("container terminal session ended", "stackId", capability.StackID, "service", capability.ServiceName, "error", err)
	}
}

func (s *Service) runTerminalSession(parent context.Context, client *websocket.Conn, capability TerminalCapability) error {
	hijacker, ok := s.engine.(terminalHijacker)
	if !ok {
		return fmt.Errorf("Docker client does not support terminal hijacking")
	}
	ownership := http.Header{
		"X-Remotee-Compose-Project": []string{},
		"X-Remotee-Compose-Service": []string{capability.ServiceName},
		"X-Remotee-Terminal-Mode":   []string{"tty"},
	}
	stack, exists, err := s.repository.Find(parent, capability.StackID)
	if err != nil || !exists {
		if err == nil {
			err = fmt.Errorf("terminal stack no longer exists")
		}
		return err
	}
	ownership.Set("X-Remotee-Compose-Project", stack.Key)
	var created dockerExecCreateResponse
	if err := s.engine.DoWithHeaders(parent, http.MethodPost, "/containers/"+dockerEscape(capability.ContainerID)+"/exec", nil,
		ownership, map[string]any{
			"AttachStdin": true, "AttachStdout": true, "AttachStderr": true,
			"Tty": true, "Cmd": capability.Command,
		}, &created); err != nil {
		return err
	}
	if created.ID == "" {
		return fmt.Errorf("Docker did not return a terminal exec ID")
	}
	operationCtx, cancel := context.WithTimeout(context.WithoutCancel(parent), terminalMaxDuration)
	defer cancel()
	dockerConnection, dockerReader, err := hijacker.Hijack(operationCtx, http.MethodPost,
		"/exec/"+dockerEscape(created.ID)+"/start", nil, nil, map[string]any{"Detach": false, "Tty": true})
	if err != nil {
		return err
	}
	defer dockerConnection.Close()
	sessionID, err := s.repository.StartTerminalSession(operationCtx, capability)
	if err != nil {
		return err
	}
	s.writeAudit(context.WithoutCancel(parent), capability.UserID, "docker.stack.terminal.start", sessionID, map[string]any{
		"stackId": capability.StackID, "serverId": capability.ServerID,
		"service": capability.ServiceName, "containerId": capability.ContainerID,
	})
	var fromClient, toClient atomic.Int64
	lastActivity := atomic.Int64{}
	lastActivity.Store(time.Now().UnixNano())
	client.SetReadLimit(1 << 20)
	input := make(chan []byte, 8)
	inputErrors := make(chan error, 1)
	outputErrors := make(chan error, 1)
	var writeMu sync.Mutex
	go func() {
		for {
			messageType, data, err := client.ReadMessage()
			if err != nil {
				inputErrors <- err
				return
			}
			if messageType != websocket.BinaryMessage && messageType != websocket.TextMessage {
				continue
			}
			copyData := append([]byte(nil), data...)
			input <- copyData
		}
	}()
	go func() {
		buffer := make([]byte, 32<<10)
		for {
			count, err := dockerReader.Read(buffer)
			if count > 0 {
				data := append([]byte(nil), buffer[:count]...)
				writeMu.Lock()
				writeErr := client.WriteMessage(websocket.BinaryMessage, data)
				writeMu.Unlock()
				if writeErr != nil {
					outputErrors <- writeErr
					return
				}
				toClient.Add(int64(count))
				lastActivity.Store(time.Now().UnixNano())
			}
			if err != nil {
				outputErrors <- err
				return
			}
		}
	}()
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	status, reason := "closed", "client disconnected"
	for {
		select {
		case data := <-input:
			if _, err := dockerConnection.Write(data); err != nil {
				status, reason = "failed", err.Error()
				goto finished
			}
			fromClient.Add(int64(len(data)))
			lastActivity.Store(time.Now().UnixNano())
		case err := <-inputErrors:
			if !websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
				reason = err.Error()
			}
			goto finished
		case err := <-outputErrors:
			if !errors.Is(err, context.Canceled) && !errors.Is(err, net.ErrClosed) && err.Error() != "EOF" {
				status, reason = "failed", err.Error()
			} else {
				reason = "container process exited"
			}
			goto finished
		case <-ticker.C:
			if time.Since(time.Unix(0, lastActivity.Load())) > terminalIdleTimeout {
				status, reason = "expired", "idle timeout"
				goto finished
			}
		case <-operationCtx.Done():
			status, reason = "expired", "maximum duration reached"
			goto finished
		}
	}

finished:
	_ = dockerConnection.Close()
	writeMu.Lock()
	_ = client.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, reason), time.Now().Add(time.Second))
	writeMu.Unlock()
	finishCtx, finishCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer finishCancel()
	_ = s.repository.FinishTerminalSession(finishCtx, sessionID, status, reason, fromClient.Load(), toClient.Load())
	s.writeAudit(finishCtx, capability.UserID, "docker.stack.terminal.stop", sessionID, map[string]any{
		"stackId": capability.StackID, "serverId": capability.ServerID,
		"status": status, "reason": reason, "bytesFromClient": fromClient.Load(), "bytesToClient": toClient.Load(),
	})
	return nil
}

func terminalOriginAllowed(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Host, r.Host)
}
