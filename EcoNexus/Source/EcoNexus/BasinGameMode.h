#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/HUD.h"
#include "GameFramework/Pawn.h"
#include "BasinGameMode.generated.h"

class ABasinActor;
class UCameraComponent;

UCLASS()
class ABasinGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    ABasinGameMode();
    virtual void RestartPlayer(AController* NewPlayer) override;
};

UCLASS()
class ABasinCameraPawn : public APawn
{
    GENERATED_BODY()

public:
    ABasinCameraPawn();
    virtual void Tick(float DeltaSeconds) override;
    const ABasinActor* GetBasin() const { return Basin; }

protected:
    virtual void BeginPlay() override;

private:
    UPROPERTY()
    TObjectPtr<ABasinActor> Basin;

    UPROPERTY()
    TObjectPtr<UCameraComponent> Camera;

    FVector Focus;
    double Azimuth = 0.0;
    double Elevation = 0.0;
    double Distance = 0.0;
    void ResetView();
    void UpdateView();
};

UCLASS()
class ABasinHUD : public AHUD
{
    GENERATED_BODY()

public:
    virtual void DrawHUD() override;
};
