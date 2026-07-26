package metrics

import (
	"bufio"
	"errors"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

type CPU struct {
	Cores        int     `json:"cores"`
	Load1        float64 `json:"load1"`
	Load5        float64 `json:"load5"`
	Load15       float64 `json:"load15"`
	UsagePercent float64 `json:"usagePercent"`
}

type Memory struct {
	TotalBytes       uint64  `json:"totalBytes"`
	AvailableBytes   uint64  `json:"availableBytes"`
	UsedBytes        uint64  `json:"usedBytes"`
	UsagePercent     float64 `json:"usagePercent"`
	SwapTotalBytes   uint64  `json:"swapTotalBytes"`
	SwapUsedBytes    uint64  `json:"swapUsedBytes"`
	SwapUsagePercent float64 `json:"swapUsagePercent"`
}

type Disk struct {
	TotalBytes          uint64  `json:"totalBytes"`
	AvailableBytes      uint64  `json:"availableBytes"`
	UsedBytes           uint64  `json:"usedBytes"`
	UsagePercent        float64 `json:"usagePercent"`
	LoadPercent         float64 `json:"loadPercent"`
	ReadBytesPerSecond  uint64  `json:"readBytesPerSecond"`
	WriteBytesPerSecond uint64  `json:"writeBytesPerSecond"`
	Devices             int     `json:"devices"`
}

type NetworkInterface struct {
	Name                      string `json:"name"`
	State                     string `json:"state"`
	Primary                   bool   `json:"primary"`
	ReceivedBytes             uint64 `json:"receivedBytes"`
	TransmittedBytes          uint64 `json:"transmittedBytes"`
	ReceivedBytesPerSecond    uint64 `json:"receivedBytesPerSecond"`
	TransmittedBytesPerSecond uint64 `json:"transmittedBytesPerSecond"`
}

type Network struct {
	ReceivedBytesPerSecond    uint64             `json:"receivedBytesPerSecond"`
	TransmittedBytesPerSecond uint64             `json:"transmittedBytesPerSecond"`
	ReceivedBytes             uint64             `json:"receivedBytes"`
	TransmittedBytes          uint64             `json:"transmittedBytes"`
	ReceivedPackets           uint64             `json:"receivedPackets"`
	TransmittedPackets        uint64             `json:"transmittedPackets"`
	Interfaces                []NetworkInterface `json:"interfaces"`
}

type Snapshot struct {
	Available     bool    `json:"available"`
	SampledAt     int64   `json:"sampledAt"`
	UptimeSeconds int64   `json:"uptimeSeconds"`
	CPU           CPU     `json:"cpu"`
	Memory        Memory  `json:"memory"`
	Disk          Disk    `json:"disk"`
	Network       Network `json:"network"`
}

type cpuCounters struct {
	total uint64
	idle  uint64
	valid bool
}

type diskCounters struct {
	sectorsRead    uint64
	sectorsWritten uint64
	busyMillis     uint64
}

type networkCounters struct {
	name               string
	receivedBytes      uint64
	transmittedBytes   uint64
	receivedPackets    uint64
	transmittedPackets uint64
	state              string
	primary            bool
}

type sampleState struct {
	initialized bool
	at          time.Time
	cpu         cpuCounters
	disks       map[string]diskCounters
	networks    map[string]networkCounters
}

type Sampler struct {
	procRoot string
	sysRoot  string
	mu       sync.Mutex
	state    sampleState
}

func New(procRoot, sysRoot string) *Sampler {
	if procRoot == "" {
		procRoot = "/proc"
	}
	if sysRoot == "" {
		sysRoot = "/sys"
	}
	return &Sampler{procRoot: procRoot, sysRoot: sysRoot}
}

func NewFromEnvironment() *Sampler {
	return New(os.Getenv("REMOTEE_SYSTEM_PROC_ROOT"), os.Getenv("REMOTEE_SYSTEM_SYS_ROOT"))
}

func (s *Sampler) Collect() Snapshot {
	now := time.Now()
	cpu := s.readCPU()
	loads := s.readLoadAverage()
	memoryValues := s.readMemory()
	disks := s.readDisks()
	networks := s.readNetworks()

	cores := runtime.NumCPU()
	if cores < 1 {
		cores = 1
	}
	out := Snapshot{
		Available:     cpu.valid || len(memoryValues) > 0,
		SampledAt:     now.UnixMilli(),
		UptimeSeconds: int64(math.Round(s.readUptime())),
		CPU: CPU{
			Cores: cores,
			Load1: round1(loads[0]), Load5: round1(loads[1]), Load15: round1(loads[2]),
			UsagePercent: round1(clampPercent(100 * loads[0] / float64(cores))),
		},
		Network: Network{Interfaces: make([]NetworkInterface, 0, len(networks))},
	}

	totalMemory := memoryValues["MemTotal"] * 1024
	availableMemory := memoryValues["MemAvailable"] * 1024
	if availableMemory == 0 {
		availableMemory = (memoryValues["MemFree"] + memoryValues["Buffers"] + memoryValues["Cached"]) * 1024
	}
	availableMemory = min(availableMemory, totalMemory)
	usedMemory := totalMemory - availableMemory
	totalSwap := memoryValues["SwapTotal"] * 1024
	freeSwap := min(memoryValues["SwapFree"]*1024, totalSwap)
	usedSwap := totalSwap - freeSwap
	out.Memory = Memory{
		TotalBytes: totalMemory, AvailableBytes: availableMemory, UsedBytes: usedMemory,
		UsagePercent: percent(usedMemory, totalMemory), SwapTotalBytes: totalSwap,
		SwapUsedBytes: usedSwap, SwapUsagePercent: percent(usedSwap, totalSwap),
	}

	var stat syscall.Statfs_t
	if err := syscall.Statfs("/", &stat); err == nil {
		blockSize := uint64(stat.Bsize)
		total := stat.Blocks * blockSize
		available := stat.Bavail * blockSize
		used := total - min(total, available)
		out.Disk.TotalBytes = total
		out.Disk.AvailableBytes = available
		out.Disk.UsedBytes = used
		out.Disk.UsagePercent = percent(used, total)
	}
	out.Disk.Devices = len(disks)

	names := make([]string, 0, len(networks))
	for name := range networks {
		names = append(names, name)
	}
	sort.Strings(names)

	s.mu.Lock()
	defer s.mu.Unlock()
	elapsed := now.Sub(s.state.at).Seconds()
	canRate := s.state.initialized && elapsed >= 0.05
	if canRate && cpu.valid && s.state.cpu.valid {
		totalDelta := positiveDelta(cpu.total, s.state.cpu.total)
		idleDelta := positiveDelta(cpu.idle, s.state.cpu.idle)
		if totalDelta > 0 {
			out.CPU.UsagePercent = round1(clampPercent(100 * float64(totalDelta-min(totalDelta, idleDelta)) / float64(totalDelta)))
		}
	}
	if canRate {
		elapsedMillis := elapsed * 1000
		var readRate, writeRate, load float64
		for name, current := range disks {
			previous, ok := s.state.disks[name]
			if !ok {
				continue
			}
			readRate += float64(positiveDelta(current.sectorsRead, previous.sectorsRead)) * 512 / elapsed
			writeRate += float64(positiveDelta(current.sectorsWritten, previous.sectorsWritten)) * 512 / elapsed
			deviceLoad := 100 * float64(positiveDelta(current.busyMillis, previous.busyMillis)) / elapsedMillis
			load = math.Max(load, deviceLoad)
		}
		out.Disk.ReadBytesPerSecond = uint64(math.Round(readRate))
		out.Disk.WriteBytesPerSecond = uint64(math.Round(writeRate))
		out.Disk.LoadPercent = round1(clampPercent(load))
	}

	for _, name := range names {
		current := networks[name]
		var receiveRate, transmitRate float64
		if canRate {
			if previous, ok := s.state.networks[name]; ok {
				receiveRate = float64(positiveDelta(current.receivedBytes, previous.receivedBytes)) / elapsed
				transmitRate = float64(positiveDelta(current.transmittedBytes, previous.transmittedBytes)) / elapsed
			}
		}
		item := NetworkInterface{
			Name: current.name, State: current.state, Primary: current.primary,
			ReceivedBytes: current.receivedBytes, TransmittedBytes: current.transmittedBytes,
			ReceivedBytesPerSecond:    uint64(math.Round(receiveRate)),
			TransmittedBytesPerSecond: uint64(math.Round(transmitRate)),
		}
		out.Network.Interfaces = append(out.Network.Interfaces, item)
		if current.primary {
			out.Network.ReceivedBytesPerSecond += item.ReceivedBytesPerSecond
			out.Network.TransmittedBytesPerSecond += item.TransmittedBytesPerSecond
			out.Network.ReceivedBytes += current.receivedBytes
			out.Network.TransmittedBytes += current.transmittedBytes
			out.Network.ReceivedPackets += current.receivedPackets
			out.Network.TransmittedPackets += current.transmittedPackets
		}
	}

	s.state = sampleState{initialized: true, at: now, cpu: cpu, disks: disks, networks: networks}
	return out
}

func (s *Sampler) readCPU() cpuCounters {
	file, err := os.Open(filepath.Join(s.procRoot, "stat"))
	if err != nil {
		return cpuCounters{}
	}
	defer file.Close()
	var label string
	fields := make([]uint64, 10)
	_, err = fmtFscan(file, &label, &fields)
	if err != nil || label != "cpu" {
		return cpuCounters{}
	}
	return cpuCounters{total: fields[0] + fields[1] + fields[2] + fields[3] + fields[4] + fields[5] + fields[6] + fields[7], idle: fields[3] + fields[4], valid: true}
}

func fmtFscan(file *os.File, label *string, fields *[]uint64) (int, error) {
	scanner := bufio.NewScanner(file)
	if !scanner.Scan() {
		return 0, scanner.Err()
	}
	parts := strings.Fields(scanner.Text())
	if len(parts) < 5 {
		return 0, errors.New("invalid cpu stat")
	}
	*label = parts[0]
	for index := range *fields {
		if index+1 >= len(parts) {
			break
		}
		value, err := strconv.ParseUint(parts[index+1], 10, 64)
		if err != nil {
			return index, err
		}
		(*fields)[index] = value
	}
	return len(parts), nil
}

func (s *Sampler) readLoadAverage() [3]float64 {
	data, _ := os.ReadFile(filepath.Join(s.procRoot, "loadavg"))
	parts := strings.Fields(string(data))
	var values [3]float64
	for index := range values {
		if index < len(parts) {
			values[index], _ = strconv.ParseFloat(parts[index], 64)
		}
	}
	return values
}

func (s *Sampler) readUptime() float64 {
	data, _ := os.ReadFile(filepath.Join(s.procRoot, "uptime"))
	parts := strings.Fields(string(data))
	if len(parts) == 0 {
		return 0
	}
	value, _ := strconv.ParseFloat(parts[0], 64)
	return math.Max(0, value)
}

func (s *Sampler) readMemory() map[string]uint64 {
	file, err := os.Open(filepath.Join(s.procRoot, "meminfo"))
	if err != nil {
		return map[string]uint64{}
	}
	defer file.Close()
	values := map[string]uint64{}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		parts := strings.Fields(scanner.Text())
		if len(parts) < 2 {
			continue
		}
		value, err := strconv.ParseUint(parts[1], 10, 64)
		if err == nil {
			values[strings.TrimSuffix(parts[0], ":")] = value
		}
	}
	return values
}

func (s *Sampler) readDisks() map[string]diskCounters {
	file, err := os.Open(filepath.Join(s.procRoot, "diskstats"))
	if err != nil {
		return map[string]diskCounters{}
	}
	defer file.Close()
	values := map[string]diskCounters{}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		parts := strings.Fields(scanner.Text())
		if len(parts) < 13 {
			continue
		}
		name := parts[2]
		if !s.monitorDisk(name) {
			continue
		}
		read, err1 := strconv.ParseUint(parts[5], 10, 64)
		written, err2 := strconv.ParseUint(parts[9], 10, 64)
		busy, err3 := strconv.ParseUint(parts[12], 10, 64)
		if err1 == nil && err2 == nil && err3 == nil {
			values[name] = diskCounters{sectorsRead: read, sectorsWritten: written, busyMillis: busy}
		}
	}
	return values
}

func (s *Sampler) monitorDisk(name string) bool {
	for _, prefix := range []string{"loop", "ram", "zram", "fd", "sr"} {
		if strings.HasPrefix(name, prefix) {
			return false
		}
	}
	path := filepath.Join(s.sysRoot, "class/block", name)
	if info, err := os.Stat(path); err != nil || !info.IsDir() {
		return false
	}
	if _, err := os.Stat(filepath.Join(path, "partition")); err == nil {
		return false
	}
	entries, err := os.ReadDir(filepath.Join(path, "slaves"))
	return errors.Is(err, os.ErrNotExist) || (err == nil && len(entries) == 0)
}

func (s *Sampler) readNetworks() map[string]networkCounters {
	primary := s.defaultRouteInterfaces()
	file, err := os.Open(filepath.Join(s.procRoot, "net/dev"))
	if err != nil {
		return map[string]networkCounters{}
	}
	defer file.Close()
	values := map[string]networkCounters{}
	scanner := bufio.NewScanner(file)
	line := 0
	for scanner.Scan() {
		line++
		if line <= 2 {
			continue
		}
		text := scanner.Text()
		colon := strings.IndexByte(text, ':')
		if colon < 0 {
			continue
		}
		name := strings.TrimSpace(text[:colon])
		if name == "" || name == "lo" {
			continue
		}
		parts := strings.Fields(text[colon+1:])
		if len(parts) < 16 {
			continue
		}
		received, err1 := strconv.ParseUint(parts[0], 10, 64)
		receivedPackets, err2 := strconv.ParseUint(parts[1], 10, 64)
		transmitted, err3 := strconv.ParseUint(parts[8], 10, 64)
		transmittedPackets, err4 := strconv.ParseUint(parts[9], 10, 64)
		if err1 != nil || err2 != nil || err3 != nil || err4 != nil {
			continue
		}
		stateData, _ := os.ReadFile(filepath.Join(s.sysRoot, "class/net", name, "operstate"))
		state := strings.TrimSpace(string(stateData))
		if state == "" {
			state = "unknown"
		}
		_, isPrimary := primary[name]
		values[name] = networkCounters{name: name, receivedBytes: received, transmittedBytes: transmitted, receivedPackets: receivedPackets, transmittedPackets: transmittedPackets, state: state, primary: len(primary) == 0 || isPrimary}
	}
	return values
}

func (s *Sampler) defaultRouteInterfaces() map[string]struct{} {
	file, err := os.Open(filepath.Join(s.procRoot, "net/route"))
	if err != nil {
		return map[string]struct{}{}
	}
	defer file.Close()
	values := map[string]struct{}{}
	scanner := bufio.NewScanner(file)
	first := true
	for scanner.Scan() {
		if first {
			first = false
			continue
		}
		parts := strings.Fields(scanner.Text())
		if len(parts) >= 2 && parts[1] == "00000000" {
			values[parts[0]] = struct{}{}
		}
	}
	return values
}

func positiveDelta(current, previous uint64) uint64 {
	if current < previous {
		return 0
	}
	return current - previous
}

func clampPercent(value float64) float64 {
	if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
		return 0
	}
	if value > 100 {
		return 100
	}
	return value
}

func percent(value, total uint64) float64 {
	if total == 0 {
		return 0
	}
	return round1(clampPercent(100 * float64(value) / float64(total)))
}

func round1(value float64) float64 {
	return math.Round(value*10) / 10
}
