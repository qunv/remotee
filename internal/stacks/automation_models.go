package stacks

import "time"

type GitSource struct {
	StackID                int64
	GitProfileID           int64
	RegistryProfileID      int64
	RepositoryURL          string
	Branch                 string
	ComposePath            string
	Enabled                bool
	CreatedBy              int64
	WebhookSecretCipher    []byte
	BuildEnabled           bool
	DockerfilePath         string
	BuildContext           string
	BuildService           string
	ImageRepository        string
	RegistryUsername       string
	RegistryPasswordCipher []byte
	LastRevision           string
	LastAuthor             string
	LastMessage            string
	LastReceivedAt         string
	CreatedAt              string
	UpdatedAt              string
}

type GitSourceSecrets struct {
	HookToken     string
	WebhookSecret string
}

type DeploymentProvenance struct {
	SourceType string
	Revision   string
	Author     string
	Message    string
}

type WebhookSubscription struct {
	ID            int64
	ProjectID     int64
	StackID       int64
	APIVersion    string
	Name          string
	TargetURL     string
	SecretCipher  []byte
	EventPatterns []string
	Enabled       bool
	CreatedBy     int64
	CreatedAt     string
	UpdatedAt     string
}

type NotificationRoute struct {
	ID            int64
	ProjectID     int64
	StackID       int64
	ProfileID     int64
	ProfileName   string
	ProviderKind  string
	Name          string
	EventPatterns []string
	Config        map[string]any
	Enabled       bool
	CreatedBy     int64
	CreatedAt     string
	UpdatedAt     string
}

type NotificationDelivery struct {
	ID                int64
	RouteID           int64
	OutboxEventID     int64
	RouteName         string
	ProviderKind      string
	ProfileID         int64
	ProfileName       string
	ProfileConfig     map[string]any
	CredentialsCipher []byte
	RouteConfig       map[string]any
	EventType         string
	AggregateType     string
	AggregateID       string
	SchemaVersion     int16
	Payload           map[string]any
	ProjectID         int64
	ProjectKey        string
	ProjectName       string
	EnvironmentID     int64
	EnvironmentKey    string
	EnvironmentName   string
	StackID           int64
	StackKey          string
	StackName         string
	ServerID          int64
	ServerKey         string
	ServerName        string
	Status            string
	Severity          string
	DedupeKey         string
	SuppressedReason  string
	Attempts          int
	AvailableAt       string
	ResponseStatus    int
	ResponseBody      string
	ProviderMessageID string
	LastError         string
	OccurredAt        string
	CreatedAt         string
	DeliveredAt       string
}

type NotificationDeliverySummary struct {
	Pending         int64
	Sending         int64
	Succeeded       int64
	Failed          int64
	Dead            int64
	Suppressed      int64
	LastSucceededAt string
	LastFailedAt    string
}

type WebhookDelivery struct {
	ID              int64
	APIVersion      string
	SubscriptionID  int64
	OutboxEventID   int64
	Subscription    string
	TargetURL       string
	SecretCipher    []byte
	EventType       string
	AggregateType   string
	AggregateID     string
	SchemaVersion   int16
	Payload         map[string]any
	ProjectID       int64
	ProjectKey      string
	ProjectName     string
	EnvironmentID   int64
	EnvironmentKey  string
	EnvironmentName string
	StackID         int64
	StackKey        string
	StackName       string
	ServerID        int64
	ServerKey       string
	ServerName      string
	Status          string
	Attempts        int
	ResponseStatus  int
	ResponseBody    string
	LastError       string
	OccurredAt      string
	CreatedAt       string
	DeliveredAt     string
}

type HealthPolicy struct {
	StackID              int64
	StackKey             string
	Mode                 string
	ServiceName          string
	EndpointURL          string
	IntervalSeconds      int
	TimeoutSeconds       int
	FailureThreshold     int
	RecoveryThreshold    int
	Enabled              bool
	ConsecutiveFailures  int
	ConsecutiveSuccesses int
	LastStatus           string
	LastError            string
	LastCheckedAt        string
	NextCheckAt          string
	CreatedAt            string
	UpdatedAt            string
}

type HealthIncident struct {
	ID             int64
	StackID        int64
	Status         string
	Cause          string
	OpenedAt       string
	ResolvedAt     string
	LastObservedAt string
}

type BackupDestination struct {
	Endpoint       string `json:"endpoint,omitempty"`
	Bucket         string `json:"bucket,omitempty"`
	Region         string `json:"region,omitempty"`
	Prefix         string `json:"prefix,omitempty"`
	AccessKey      string `json:"accessKey,omitempty"`
	SecretKey      string `json:"secretKey,omitempty"`
	ForcePathStyle bool   `json:"forcePathStyle,omitempty"`
}

type BackupSchedule struct {
	ID                 int64
	StackID            int64
	StorageProfileID   int64
	StackKey           string
	Name               string
	Engine             string
	ServiceName        string
	NetworkName        string
	DatabaseName       string
	DatabaseUser       string
	PasswordSecretName string
	DatabaseHost       string
	DatabasePort       int
	IntervalMinutes    int
	RetentionCount     int
	DestinationType    string
	DestinationCipher  []byte
	Enabled            bool
	NextRunAt          string
	LastRunAt          string
	CreatedAt          string
	UpdatedAt          string
}

type BackupRun struct {
	ID             int64
	ScheduleID     int64
	StackID        int64
	Status         string
	ObjectKey      string
	LocalPath      string
	SizeBytes      int64
	ChecksumSHA256 string
	Output         string
	ErrorMessage   string
	StartedAt      string
	FinishedAt     string
}

type RestoreRun struct {
	ID                     int64
	BackupRunID            int64
	ScheduleID             int64
	StackID                int64
	Mode                   string
	TargetDatabaseName     string
	Status                 string
	ExpectedChecksumSHA256 string
	ActualChecksumSHA256   string
	Output                 string
	ErrorMessage           string
	RequestedBy            int64
	StartedAt              string
	FinishedAt             string
}

type RestoreDrillPolicy struct {
	ID              int64
	ScheduleID      int64
	StackID         int64
	IntervalMinutes int
	Enabled         bool
	NextRunAt       string
	LastRunAt       string
	ClaimedAt       string
	CreatedBy       int64
	CreatedAt       string
	UpdatedAt       string
}

type healthObservation struct {
	Healthy bool
	Message string
	At      time.Time
}
