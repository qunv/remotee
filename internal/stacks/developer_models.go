package stacks

type CatalogPin struct {
	Slug    string
	Version string
}

type ScheduledTask struct {
	ID             int64
	StackID        int64
	StackKey       string
	Name           string
	ServiceName    string
	Command        []string
	CronExpression string
	Timezone       string
	TimeoutSeconds int
	Enabled        bool
	NextRunAt      string
	CreatedAt      string
	UpdatedAt      string
}

type ScheduledTaskRun struct {
	ID              int64
	TaskID          int64
	StackID         int64
	Status          string
	ContainerID     string
	ExitCode        int
	Output          string
	ErrorMessage    string
	StartedAt       string
	ClaimedAt       string
	CancelRequested string
	FinishedAt      string
}

type SourceBuildRun struct {
	ID             int64
	StackID        int64
	Revision       string
	Status         string
	ImageReference string
	ImageDigest    string
	ActorID        int64
	Output         string
	ErrorMessage   string
	StartedAt      string
	ClaimedAt      string
	FinishedAt     string
}

type StackRoute struct {
	ID                int64
	StackID           int64
	StackKey          string
	Domain            string
	ServiceName       string
	TargetPort        int
	TLSMode           string
	Enabled           bool
	Status            string
	CertificateStatus string
	LastError         string
	CreatedAt         string
	UpdatedAt         string
}

type EdgeProxyState struct {
	HTTPPort        int
	HTTPSPort       int
	ConfigRevision  string
	AppliedRevision string
	Status          string
	LastError       string
	UpdatedAt       string
}
