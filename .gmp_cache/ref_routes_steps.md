# Return an Encoded Polyline Between Each Step Along a Route

This workflow outlines how to compute a route between two or more sets of
latitude/longitude coordinates and return an encoded polyline for each
individual step along the route using the Routes API (Web API / REST and gRPC).

## Overview

To retrieve step-by-step polylines between multiple locations, send a request to
the `computeRoutes` method:

-   **REST Endpoint**: `POST
    https://routes.googleapis.com/directions/v2:computeRoutes`
-   **gRPC Method**: `google.maps.routing.v2.Routes.ComputeRoutes`

### Key Configuration Requirements

1.  **Waypoints (Two or more coordinates)**:
    -   Provide `origin` and `destination` using `location.latLng` objects
        (`latitude` and `longitude`).
    -   If routing between more than two points, include an `intermediates`
        array of waypoints between the origin and destination.
2.  **Response Field Mask (`X-Goog-FieldMask`)**:
    -   The Routes API requires an explicit field mask to specify which fields
        to return.
    -   To receive an encoded polyline for **each step** along the route,
        include `routes.legs.steps.polyline.encodedPolyline` in the
        `X-Goog-FieldMask` header.
    -   You can also request the overall route polyline
        (`routes.polyline.encodedPolyline`) or leg-level polylines
        (`routes.legs.polyline.encodedPolyline`), along with distance and
        duration metrics.
3.  **Headers**:
    -   `Content-Type: application/json`
    -   `X-Goog-Api-Key: YOUR_API_KEY`
    -   `X-Goog-FieldMask: routes.legs.steps.polyline.encodedPolyline,...`
    -   `X-Goog-Maps-Solution-ID: gmp_git_agentskills_v1`

--------------------------------------------------------------------------------

## Implementation Examples

### 1. HTTP REST Request (cURL)

The following example requests a driving route from an origin to a destination
via an intermediate waypoint, returning step-by-step encoded polylines, step
navigation instructions, and overall route metrics.

```bash
curl -X POST -d '{
  "origin": {
    "location": {
      "latLng": {
        "latitude": 37.419734,
        "longitude": -122.0827784
      }
    }
  },
  "intermediates": [
    {
      "location": {
        "latLng": {
          "latitude": 37.418500,
          "longitude": -122.081000
        }
      }
    }
  ],
  "destination": {
    "location": {
      "latLng": {
        "latitude": 37.417670,
        "longitude": -122.079595
      }
    }
  },
  "travelMode": "DRIVE",
  "routingPreference": "TRAFFIC_AWARE",
  "computeAlternativeRoutes": false,
  "routeModifiers": {
    "avoidTolls": false,
    "avoidHighways": false,
    "avoidFerries": false
  },
  "languageCode": "en-US",
  "units": "METRIC"
}' \
-H 'Content-Type: application/json' \
-H 'X-Goog-Api-Key: YOUR_API_KEY' \
-H 'X-Goog-Maps-Solution-ID: gmp_git_agentskills_v1' \
-H 'X-Goog-FieldMask: routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration' \
'https://routes.googleapis.com/directions/v2:computeRoutes'
```

### Example JSON Response

The response groups steps under `routes[].legs[].steps[]`, where each leg
corresponds to a segment between two consecutive waypoints (e.g., `origin` to
`intermediates[0]`, and `intermediates[0]` to `destination`):

```json
{
  "routes": [
    {
      "legs": [
        {
          "steps": [
            {
              "distanceMeters": 150,
              "staticDuration": "30s",
              "polyline": {
                "encodedPolyline": "ipkcFfichVnP@j@B"
              }
            },
            {
              "distanceMeters": 220,
              "staticDuration": "45s",
              "polyline": {
                "encodedPolyline": "LoFVwM{E?"
              }
            }
          ]
        },
        {
          "steps": [
            {
              "distanceMeters": 402,
              "staticDuration": "90s",
              "polyline": {
                "encodedPolyline": "a~l~Fjk~uOwHJy@P"
              }
            }
          ]
        }
      ],
      "distanceMeters": 772,
      "duration": "165s",
      "polyline": {
        "encodedPolyline": "ipkcFfichVnP@j@BLoFVwM{E?a~l~Fjk~uOwHJy@P"
      }
    }
  ]
}
```

> **Note:** To decode the polylines returned in the response and render them on
> a map, use the Google Maps
> [Interactive Polyline Encoder Utility](https://developers.google.com/maps/documentation/utilities/polylineutility)
> or a Geometry library in your target client SDK.

--------------------------------------------------------------------------------

### 2. Node.js (REST `fetch`)

```javascript
const apiKey = process.env.GOOGLE_MAPS_API_KEY || 'YOUR_API_KEY';

async function getStepPolylines() {
  const url = 'https://routes.googleapis.com/directions/v2:computeRoutes';

  const requestBody = {
    origin: {
      location: {
        latLng: { latitude: 37.419734, longitude: -122.0827784 }
      }
    },
    intermediates: [
      {
        location: {
          latLng: { latitude: 37.418500, longitude: -122.081000 }
        }
      }
    ],
    destination: {
      location: {
        latLng: { latitude: 37.417670, longitude: -122.079595 }
      }
    },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    languageCode: 'en-US',
    units: 'METRIC'
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-Maps-Solution-ID': 'gmp_git_agentskills_v1',
      'X-Goog-FieldMask': 'routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.polyline.encodedPolyline'
    },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    throw new Error(`HTTP error! Status: ${response.status} - ${await response.text()}`);
  }

  const data = await response.json();

  // Extract step polylines across all legs
  const route = data.routes?.[0];
  if (route && route.legs) {
    route.legs.forEach((leg, legIndex) => {
      console.log(`--- Leg ${legIndex + 1} ---`);
      leg.steps?.forEach((step, stepIndex) => {
        console.log(`Step ${stepIndex + 1} Polyline:`, step.polyline?.encodedPolyline);
      });
    });
  }
}

getStepPolylines().catch(console.error);
```

--------------------------------------------------------------------------------

### 3. Go (gRPC Request)

When using gRPC, pass the `X-Goog-Api-Key`, `X-Goog-Fieldmask`, and
`X-Goog-Maps-Solution-ID` in the outgoing context metadata.

```go
package main

import (
    "context"
    "crypto/tls"
    "fmt"
    "log"
    "time"

    routespb "google.golang.org/genproto/googleapis/maps/routing/v2"
    "google.golang.org/genproto/googleapis/type/latlng"
    "google.golang.org/grpc"
    "google.golang.org/grpc/credentials"
    "google.golang.org/grpc/metadata"
)

const (
    fieldMask  = "routes.legs.steps.polyline.encodedPolyline,routes.polyline.encodedPolyline"
    apiKey     = "INSERT_API_KEY_HERE"
    serverAddr = "routes.googleapis.com:443"
)

func createWaypoint(lat, lng float64) *routespb.Waypoint {
    return &routespb.Waypoint{
        LocationType: &routespb.Waypoint_Location{
            Location: &routespb.Location{
                LatLng: &latlng.LatLng{
                    Latitude:  lat,
                    Longitude: lng,
                },
            },
        },
    }
}

func main() {
    config := tls.Config{}
    conn, err := grpc.Dial(serverAddr,
        grpc.WithTransportCredentials(credentials.NewTLS(&config)))
    if err != nil {
        log.Fatalf("Failed to connect: %v", err)
    }
    defer conn.Close()

    client := routespb.NewRoutesClient(conn)
    ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
    defer cancel()

    ctx = metadata.AppendToOutgoingContext(ctx,
        "X-Goog-Api-Key", apiKey,
        "X-Goog-Fieldmask", fieldMask,
        "X-Goog-Maps-Solution-ID", "gmp_git_agentskills_v1",
    )

    req := &routespb.ComputeRoutesRequest{
        Origin:      createWaypoint(37.419734, -122.0827784),
        Destination: createWaypoint(37.417670, -122.079595),
        Intermediates: []*routespb.Waypoint{
            createWaypoint(37.418500, -122.081000),
        },
        TravelMode:        routespb.RouteTravelMode_DRIVE,
        RoutingPreference: routespb.RoutingPreference_TRAFFIC_AWARE,
        Units:             routespb.Units_METRIC,
        PolylineQuality:   routespb.PolylineQuality_OVERVIEW,
    }

    resp, err := client.ComputeRoutes(ctx, req)
    if err != nil {
        log.Fatal(err)
    }

    for _, route := range resp.GetRoutes() {
        for lIdx, leg := range route.GetLegs() {
            for sIdx, step := range leg.GetSteps() {
                fmt.Printf("Leg %d, Step %d Encoded Polyline: %s\n",
                    lIdx+1, sIdx+1, step.GetPolyline().GetEncodedPolyline())
            }
        }
    }
}
```

--------------------------------------------------------------------------------

## Troubleshooting & Best Practices

-   **Missing Response Fields**: If `steps` or `encodedPolyline` are missing
    from the response, verify that `X-Goog-FieldMask` explicitly includes
    `routes.legs.steps.polyline.encodedPolyline`. Using `*` works for testing,
    but is discouraged in production due to higher latency and billing
    implications.
-   **Polyline Quality**: If higher-resolution polylines are needed, set
    `"polylineQuality": "HIGH_QUALITY"` in the request body (default is
    `"OVERVIEW"`). Note that `HIGH_QUALITY` polylines have higher latency than
    `OVERVIEW`.
-   **Invalid Argument Errors**: Ensure latitude values are within `[-90, 90]`
    and longitude values are within `[-180, 180]`, and that the Routes API is
    enabled on your Google Cloud project.
