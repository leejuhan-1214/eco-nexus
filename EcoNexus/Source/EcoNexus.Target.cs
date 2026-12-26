using UnrealBuildTool;

public class EcoNexusTarget : TargetRules
{
    public EcoNexusTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.V5;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_5;
        ExtraModuleNames.Add("EcoNexus");
    }
}
