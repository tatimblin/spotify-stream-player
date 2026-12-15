package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"spotify-stream-player/server/modules/broker"
	"spotify-stream-player/server/modules/player"
	"strings"
	"time"

	"github.com/joho/godotenv"
	"golang.org/x/net/http2"
	"golang.org/x/net/http2/h2c"
)

func main() {
	log.Print("starting server...")

	// Load .env for local development. In production (e.g. Cloud Run) there is no
	// .env file — env vars are injected by the platform — so a missing file is
	// not fatal; we fall back to the real environment.
	if err := godotenv.Load(".env"); err != nil {
		log.Printf("no .env file loaded (%s); using environment variables", err)
	}

	ORIGINS := os.Getenv("ORIGINS")
	allowedOrigins := make(map[string]bool)
	if ORIGINS != "" {
		for _, origin := range strings.Split(ORIGINS, ",") {
			allowedOrigins[origin] = true
		}
	}

	var (
		state       = player.PlayerState{}
		broker      = broker.NewBroker(allowedOrigins)
		player      = player.NewPlayer()
		pollingRate = time.Second * 5
	)

	go func() {
		for {
			// A first client joining wakes the loop early, and is sent the
			// reading even if it hasn't changed (it was sent no replay).
			fresh := false
			select {
			case <-time.After(pollingRate):
			case <-broker.Wake:
				fresh = true
			}
			updatePollingRate(&pollingRate, state.Playing)

			if !broker.IsListening() {
				continue
			}

			newState, err := player.NowPlaying()
			if err != nil {
				fmt.Printf("Error: %s\n", err)
				continue
			}

			if !player.DetectStateChange(&newState) && !fresh {
				// Skip; No change detected
				continue
			}

			// Update state reference
			state = newState
			player.SetPreviousState(&state)

			b, err := json.Marshal(state)
			if err != nil {
				fmt.Printf("Error marshaling state: %s\n", err)
				continue
			}

			fmt.Printf("Sending state update: %s\n", string(b))
			broker.Notify(b)
		}
	}()

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
		log.Printf("defaulting on port %s", port)
	}

	h2s := &http2.Server{}
	handler := http.HandlerFunc(broker.ServeHTTP)

	server := &http.Server{
		Addr:    ":" + port,
		Handler: h2c.NewHandler(handler, h2s),
	}
	log.Fatal("HTTP server error: ", server.ListenAndServe())
}

func updatePollingRate(pollingRate *time.Duration, playState bool) {
	if playState {
		*pollingRate = time.Duration(time.Second * 2)
	} else {
		*pollingRate = time.Duration(time.Second * 10)
	}
}
