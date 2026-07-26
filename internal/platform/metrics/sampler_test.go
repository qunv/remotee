package metrics

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func writeFixture(t *testing.T, root, relative, content string) {
	t.Helper()
	path := filepath.Join(root, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func prepareFixture(t *testing.T) (string, string) {
	t.Helper()
	procRoot := filepath.Join(t.TempDir(), "proc")
	sysRoot := filepath.Join(t.TempDir(), "sys")
	writeFixture(t, procRoot, "stat", "cpu  100 10 20 200 5 2 3 0 0 0\n")
	writeFixture(t, procRoot, "loadavg", "1.00 0.50 0.25 1/100 1\n")
	writeFixture(t, procRoot, "uptime", "123.4 100.0\n")
	writeFixture(t, procRoot, "meminfo", "MemTotal: 1000 kB\nMemAvailable: 400 kB\nSwapTotal: 200 kB\nSwapFree: 50 kB\n")
	writeFixture(t, procRoot, "diskstats", "8 0 sda 1 0 100 0 1 0 200 0 0 100 0\n")
	writeFixture(t, procRoot, "net/dev", "Inter-| Receive | Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n  eth0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0\n")
	writeFixture(t, procRoot, "net/route", "Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\neth0 00000000 00000000 0003 0 0 0 00000000 0 0 0\n")
	if err := os.MkdirAll(filepath.Join(sysRoot, "class/block/sda/slaves"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeFixture(t, sysRoot, "class/net/eth0/operstate", "up\n")
	return procRoot, sysRoot
}

func TestSamplerCollectsLegacyContract(t *testing.T) {
	procRoot, sysRoot := prepareFixture(t)
	sampler := New(procRoot, sysRoot)
	first := sampler.Collect()
	if !first.Available || first.UptimeSeconds != 123 {
		t.Fatalf("unexpected availability/uptime: %+v", first)
	}
	if first.Memory.TotalBytes != 1000*1024 || first.Memory.UsedBytes != 600*1024 || first.Memory.UsagePercent != 60 {
		t.Fatalf("unexpected memory: %+v", first.Memory)
	}
	if first.Disk.Devices != 1 {
		t.Fatalf("unexpected disk devices: %+v", first.Disk)
	}
	if len(first.Network.Interfaces) != 1 || !first.Network.Interfaces[0].Primary || first.Network.ReceivedBytes != 1000 {
		t.Fatalf("unexpected network: %+v", first.Network)
	}
	if first.Network.Interfaces == nil {
		t.Fatal("interfaces must encode as an array")
	}
}

func TestSamplerCalculatesRatesFromPreviousSample(t *testing.T) {
	procRoot, sysRoot := prepareFixture(t)
	sampler := New(procRoot, sysRoot)
	_ = sampler.Collect()
	time.Sleep(60 * time.Millisecond)
	writeFixture(t, procRoot, "stat", "cpu  150 10 20 220 5 2 3 0 0 0\n")
	writeFixture(t, procRoot, "diskstats", "8 0 sda 1 0 160 0 1 0 260 0 0 130 0\n")
	writeFixture(t, procRoot, "net/dev", "Inter-| Receive | Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n  eth0: 1600 16 0 0 0 0 0 0 2600 26 0 0 0 0 0 0\n")
	second := sampler.Collect()
	if second.CPU.UsagePercent <= 0 || second.Disk.LoadPercent <= 0 {
		t.Fatalf("expected positive CPU/disk rates: cpu=%v disk=%v", second.CPU.UsagePercent, second.Disk.LoadPercent)
	}
	if second.Disk.ReadBytesPerSecond == 0 || second.Disk.WriteBytesPerSecond == 0 {
		t.Fatalf("expected disk throughput: %+v", second.Disk)
	}
	if second.Network.ReceivedBytesPerSecond == 0 || second.Network.TransmittedBytesPerSecond == 0 {
		t.Fatalf("expected network throughput: %+v", second.Network)
	}
}

func TestSamplerHandlesMissingFiles(t *testing.T) {
	sampler := New(t.TempDir(), t.TempDir())
	snapshot := sampler.Collect()
	if snapshot.Available {
		t.Fatalf("missing fixture should be unavailable: %+v", snapshot)
	}
	if snapshot.Network.Interfaces == nil {
		t.Fatal("interfaces must remain a non-null array")
	}
}
