//go:build !linux

package observability

func residentSetBytes() uint64 { return 0 }
