using UnrealBuildTool;

public class EcoNexusEditorTarget : TargetRules
{
    public EcoNexusEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.V5;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_5;
        ExtraModuleNames.Add("EcoNexus");
    }
}
