package sharing

import (
	"bytes"
	"fmt"

	qrcode "github.com/skip2/go-qrcode"
)

func qrSVG(value string) ([]byte, error) {
	code, err := qrcode.New(value, qrcode.Medium)
	if err != nil {
		return nil, err
	}
	code.DisableBorder = false
	bitmap := code.Bitmap()
	if len(bitmap) == 0 {
		return nil, fmt.Errorf("empty QR bitmap")
	}
	const scale = 4
	size := len(bitmap) * scale
	var output bytes.Buffer
	fmt.Fprintf(&output, `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%%" height="100%%" fill="#fff"/><path fill="#000" d="`, size, size, size, size)
	for row, values := range bitmap {
		for column, dark := range values {
			if dark {
				fmt.Fprintf(&output, "M%d %dh%dv%dh-%dz", column*scale, row*scale, scale, scale, scale)
			}
		}
	}
	output.WriteString(`"/></svg>`)
	return output.Bytes(), nil
}
