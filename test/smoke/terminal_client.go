package main

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: terminal_client websocket-url")
		os.Exit(2)
	}
	url := os.Args[1]
	connection, response, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		if response != nil {
			fmt.Fprintf(os.Stderr, "terminal handshake failed: HTTP %d\n", response.StatusCode)
		}
		panic(err)
	}
	defer connection.Close()
	_ = connection.SetReadDeadline(time.Now().Add(20 * time.Second))
	if err := connection.WriteMessage(websocket.TextMessage, []byte("echo phase3-terminal-ok; exit\n")); err != nil {
		panic(err)
	}
	var output strings.Builder
	for output.Len() < 1<<20 {
		_, data, err := connection.ReadMessage()
		if err != nil {
			break
		}
		output.Write(data)
		if strings.Contains(output.String(), "phase3-terminal-ok") {
			fmt.Print(output.String())
			return
		}
	}
	fmt.Fprintln(os.Stderr, output.String())
	panic("terminal marker was not received")
}
