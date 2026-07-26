package compose

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"
)

type Runner struct {
	Binary     string
	DockerHost string
	Timeout    time.Duration
	MaxOutput  int
}
type Result struct {
	Stdout   string
	Stderr   string
	ExitCode int
}

func New() *Runner { return &Runner{Binary: "docker", Timeout: 2 * time.Minute, MaxOutput: 4 << 20} }
func (r *Runner) Run(ctx context.Context, dir string, args ...string) (Result, error) {
	return r.RunWithTimeout(ctx, dir, r.Timeout, args...)
}
func (r *Runner) RunWithTimeout(ctx context.Context, dir string, timeout time.Duration, args ...string) (Result, error) {
	if timeout <= 0 {
		timeout = 2 * time.Minute
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	full := append([]string{"compose"}, args...)
	cmd := exec.CommandContext(runCtx, r.Binary, full...)
	cmd.Dir = dir
	cmd.Env = os.Environ()
	if r.DockerHost != "" {
		cmd.Env = append(cmd.Env, "DOCKER_HOST="+r.DockerHost)
	}
	cmd.Env = append(cmd.Env,
		"COMPOSE_INTERACTIVE_NO_CLI=1",
		"DOCKER_BUILDKIT=0",
	)
	var out, stderr limitedBuffer
	out.max = r.MaxOutput
	stderr.max = r.MaxOutput
	cmd.Stdout = &out
	cmd.Stderr = &stderr
	err := cmd.Run()
	result := Result{Stdout: out.String(), Stderr: stderr.String()}
	if exit, ok := err.(*exec.ExitError); ok {
		result.ExitCode = exit.ExitCode()
	}
	if runCtx.Err() != nil {
		return result, fmt.Errorf("compose command timed out: %w", runCtx.Err())
	}
	return result, err
}

type limitedBuffer struct {
	bytes.Buffer
	max int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	original := len(p)
	remaining := b.max - b.Len()
	if remaining > 0 {
		if len(p) > remaining {
			p = p[:remaining]
		}
		_, _ = b.Buffer.Write(p)
	}
	return original, nil
}
func Sanitize(args []string) string { return strings.Join(args, " ") }
