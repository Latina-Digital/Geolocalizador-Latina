# Snap to Roads

## Overview

The Snap to Roads capability of the Roads API takes up to 100 GPS points
collected along a route and returns a set of latitude/longitude coordinates
snapped to the most likely road segments the vehicle was traveling along.
Optionally, you can request that the path be interpolated, resulting in a smooth
polyline that follows the exact geometry of the road (including corners and
tunnels).

## Request Endpoint

Send an HTTPS `GET` request to the following endpoint:

```
https://roads.googleapis.com/v1/snapToRoads?parameters&key=YOUR_API_KEY
```

### Headers

When making REST calls, include the usage attribution header:

-   `X-Goog-Maps-Solution-ID: gmp_git_agentskills_v1`

*(Alternatively, if custom HTTP headers are unsupported in your environment,
append `&solution_id=gmp_git_agentskills_v1` directly to the request URL
parameters).*

## Parameters

### Required Parameters

-   **`path`**: The path to be snapped. Accepts a list of up to 100
    latitude/longitude pairs.
    -   **Format**: Latitude and longitude values must be separated by commas
        (`,`), and coordinate pairs must be separated by the pipe character
        (`|`, or `%7C` when URL-encoded).
    -   **Example**:
        `path=60.170880,24.942795|60.170879,24.942796|60.170877,24.942796`
    -   **Best Practice**: Consecutive pairs of points should be within **300
        meters** of each other to ensure optimal snap-to-road quality and handle
        GPS signal noise or jumps.
-   **`key`**: Your Google Maps Platform API key.

### Optional Parameters

-   **`interpolate`** (`boolean`): Whether to interpolate a path to include all
    points forming the full road geometry.
    -   Defaults to `false`.
    -   When set to `true`, additional interpolated points are returned so the
        path smoothly follows the curvature of the road. Interpolated paths will
        typically contain more points than the original `path`.

## Code Examples

### cURL

```bash
curl -L -X GET 'https://roads.googleapis.com/v1/snapToRoads?path=-35.27801%2C149.12958%7C-35.28032%2C149.12907%7C-35.28099%2C149.12929%7C-35.28144%2C149.12984%7C-35.28194%2C149.13003%7C-35.28282%2C149.12956%7C-35.28302%2C149.12881%7C-35.28473%2C149.12836&interpolate=true&key=YOUR_API_KEY' \
  -H 'X-Goog-Maps-Solution-ID: gmp_git_agentskills_v1'
```

### JavaScript (Fetch API)

```javascript
async function snapToRoads(coordinates, apiKey, interpolate = true) {
  // Format array of {lat, lng} objects into "lat,lng|lat,lng"
  const pathParam = coordinates
    .map(coord => `${coord.lat},${coord.lng}`)
    .join('|');

  const url = new URL('https://roads.googleapis.com/v1/snapToRoads');
  url.searchParams.append('path', pathParam);
  url.searchParams.append('interpolate', interpolate.toString());
  url.searchParams.append('key', apiKey);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'X-Goog-Maps-Solution-ID': 'gmp_git_agentskills_v1'
    }
  });

  if (!response.ok) {
    throw new Error(`Roads API error: ${response.status} ${response.statusText}`);
  }

  return await response.json();
}

// Example usage:
const gpsPoints = [
  { lat: -35.27801, lng: 149.12958 },
  { lat: -35.28032, lng: 149.12907 },
  { lat: -35.28099, lng: 149.12929 }
];

snapToRoads(gpsPoints, 'YOUR_API_KEY', true)
  .then(data => console.log(data.snappedPoints))
  .catch(err => console.error(err));
```

## Response Schema

The API returns a JSON object representing a `SnapToRoadsResponse`.

### `SnapToRoadsResponse`

Field            | Type                  | Required | Description
:--------------- | :-------------------- | :------- | :----------
`snappedPoints`  | `Array<SnappedPoint>` | Optional | An array of snapped points along the road geometry.
`warningMessage` | `string`              | Optional | A string containing a user-visible warning (e.g., if points are too far apart).

### `SnappedPoint`

Field           | Type                       | Required     | Description
:-------------- | :------------------------- | :----------- | :----------
`location`      | `LatitudeLongitudeLiteral` | **Required** | An object containing `latitude` (`number`) and `longitude` (`number`) in decimal degrees.
`placeId`       | `string`                   | **Required** | A unique identifier for the road segment.
`originalIndex` | `number`                   | Optional     | Zero-based integer indicating the corresponding coordinate index in the original `path` request. **Note:** Points added via `interpolate=true` will not have an `originalIndex` field.

### Example Response

```json
{
  "snappedPoints": [
    {
      "location": {
        "latitude": -35.27800489993019,
        "longitude": 149.129531998742
      },
      "originalIndex": 0,
      "placeId": "ChIJr_xl0GdNFmsRsUtUbW7qABM"
    },
    {
      "location": {
        "latitude": -35.2784195,
        "longitude": 149.12946589999999
      },
      "placeId": "ChIJr_xl0GdNFmsRsUtUbW7qABM"
    },
    {
      "location": {
        "latitude": -35.280323564795005,
        "longitude": 149.1290903128365
      },
      "originalIndex": 1,
      "placeId": "ChIJOyypT2hNFmsRZBtscGL0htw"
    }
  ]
}
```
