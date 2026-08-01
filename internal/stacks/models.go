package stacks

import "encoding/json"

const (
	keepSecretMarker       = "__REMOTEE_KEEP_SECRET__"
	legacyKeepSecretMarker = "__SERVER_MANAGER_KEEP_SECRET__"
)

type Stack struct {
	ID                int64
	ProjectID         int64
	EnvironmentID     int64
	ServerID          int64
	ParentStackID     int64
	PreviewKey        string
	Key               string
	Name              string
	Description       string
	CurrentVersionID  int64
	DeployedVersionID int64
	VersionNumber     int
	ComposeYAML       string
	Environment       map[string]string
	Secrets           map[string]string
	Config            map[string]any
	Note              string
	CreatedByName     string
	CreatedAt         string
	UpdatedAt         string
}

type Version struct {
	ID            int64
	StackID       int64
	VersionNumber int
	ComposeYAML   string
	Environment   map[string]string
	Secrets       map[string]string
	Config        map[string]any
	Note          string
	CreatedByName string
	CreatedAt     string
}

type StackPayload struct {
	ProjectID     int64             `json:"projectId"`
	EnvironmentID int64             `json:"environmentId"`
	ServerID      int64             `json:"serverId"`
	ParentStackID int64             `json:"parentStackId"`
	PreviewKey    string            `json:"previewKey"`
	Key           string            `json:"key"`
	Name          string            `json:"name"`
	Description   string            `json:"description"`
	ComposeYAML   string            `json:"composeYaml"`
	Environment   map[string]string `json:"environment"`
	Secrets       map[string]string `json:"secrets"`
	Note          string            `json:"note"`
	Deploy        *bool             `json:"deploy"`
}

func objectJSON(value any) string {
	data, err := json.Marshal(value)
	if err != nil {
		return "{}"
	}
	return string(data)
}

func decodeObject(value string) map[string]any {
	output := map[string]any{}
	_ = json.Unmarshal([]byte(value), &output)
	return output
}

func decodeStringObject(value string) map[string]string {
	output := map[string]string{}
	_ = json.Unmarshal([]byte(value), &output)
	return output
}
