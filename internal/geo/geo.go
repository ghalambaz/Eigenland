// Package geo holds the district borders of Germany (NUTS 3 regions = Kreise).
// Borders: © EuroGeographics, Eurostat GISCO, via github.com/eurostat/Nuts2json.
package geo

import _ "embed"

//go:embed districts.json
var DistrictsJSON []byte
