#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "BasinActor.generated.h"

class UInstancedStaticMeshComponent;
class UMaterialInterface;
class UProceduralMeshComponent;

enum class EBasinLayout : uint8 { Original, Corridor, Distributed };

struct FBasinCell
{
    double ElevationM = 0.0;
    FName Cover;
    bool bResidential = false;
    bool bCorridor = false;
    bool bDistributed = false;
};

UCLASS()
class ABasinActor : public AActor
{
    GENERATED_BODY()

public:
    ABasinActor();
    void SetLayout(EBasinLayout NewLayout);
    EBasinLayout GetLayout() const { return Layout; }
    const FString& GetLoadError() const { return LoadError; }

protected:
    virtual void BeginPlay() override;

private:
    UPROPERTY()
    TObjectPtr<UProceduralMeshComponent> Terrain;

    UPROPERTY()
    TObjectPtr<UMaterialInterface> BaseMaterial;

    UPROPERTY()
    TArray<TObjectPtr<UInstancedStaticMeshComponent>> Models;

    TArray<FBasinCell> Cells;
    EBasinLayout Layout = EBasinLayout::Corridor;
    FString LoadError;

    bool LoadMap();
    void BuildScene();
};
