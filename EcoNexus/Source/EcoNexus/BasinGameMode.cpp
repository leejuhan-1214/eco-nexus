#include "BasinGameMode.h"

#include "BasinActor.h"
#include "Camera/CameraComponent.h"
#include "Engine/Canvas.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"

ABasinGameMode::ABasinGameMode()
{
    DefaultPawnClass = ABasinCameraPawn::StaticClass();
    HUDClass = ABasinHUD::StaticClass();
}

void ABasinGameMode::RestartPlayer(AController* NewPlayer)
{
    // The engine's empty Entry level has no PlayerStart.
    RestartPlayerAtTransform(NewPlayer, FTransform::Identity);
}

ABasinCameraPawn::ABasinCameraPawn()
{
    PrimaryActorTick.bCanEverTick = true;
    Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
    SetRootComponent(Camera);
    Camera->SetFieldOfView(68.0f);
    Camera->bUsePawnControlRotation = false;
}

void ABasinCameraPawn::BeginPlay()
{
    Super::BeginPlay();
    Basin = GetWorld()->SpawnActor<ABasinActor>();
    ResetView();
}

void ABasinCameraPawn::ResetView()
{
    Focus = FVector(32000.0, 32000.0, 1000.0);
    Distance = 112000.0;
    Azimuth = -60.0;
    Elevation = 43.0;
    UpdateView();
}

void ABasinCameraPawn::UpdateView()
{
    const FRotator Look(-Elevation, Azimuth, 0.0);
    FVector Position = Focus - Look.Vector() * Distance;
    Position.Z = FMath::Max(Position.Z, 4300.0);
    SetActorLocationAndRotation(Position, (Focus - Position).Rotation());
}

void ABasinCameraPawn::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    auto* PC = Cast<APlayerController>(GetController());
    if (!PC || !Basin) return;

    if (PC->WasInputKeyJustPressed(EKeys::One)) Basin->SetLayout(EBasinLayout::Original);
    if (PC->WasInputKeyJustPressed(EKeys::Two)) Basin->SetLayout(EBasinLayout::Corridor);
    if (PC->WasInputKeyJustPressed(EKeys::Three)) Basin->SetLayout(EBasinLayout::Distributed);
    if (PC->WasInputKeyJustPressed(EKeys::R)) ResetView();
    if (PC->WasInputKeyJustPressed(EKeys::F))
    {
        Focus = FVector(32000.0, 24000.0, 1100.0);
        Distance = 33000.0;
        Elevation = 32.0;
    }
    if (PC->WasInputKeyJustPressed(EKeys::H))
    {
        ResetView();
        Elevation = 89.9;
        Azimuth = -90.0;
        Distance = 102000.0;
    }
    if (PC->IsInputKeyDown(EKeys::RightMouseButton))
    {
        float DX = 0.0f;
        float DY = 0.0f;
        PC->GetInputMouseDelta(DX, DY);
        Azimuth += DX * 0.35;
        Elevation = FMath::Clamp(Elevation - DY * 0.35, 12.0, 89.9);
    }
    if (PC->WasInputKeyJustPressed(EKeys::MouseScrollUp)) Distance *= 0.85;
    if (PC->WasInputKeyJustPressed(EKeys::MouseScrollDown)) Distance /= 0.85;
    Distance = FMath::Clamp(Distance, 7500.0, 180000.0);

    const FVector Forward = FRotator(0.0, Azimuth, 0.0).Vector();
    const FVector Right(-Forward.Y, Forward.X, 0.0);
    const int32 Along = PC->IsInputKeyDown(EKeys::W) - PC->IsInputKeyDown(EKeys::S);
    const int32 Across = PC->IsInputKeyDown(EKeys::D) - PC->IsInputKeyDown(EKeys::A);
    Focus += (Forward * Along + Right * Across) * (DeltaSeconds * Distance * 0.48);
    Focus.X = FMath::Clamp(Focus.X, 0.0, 64000.0);
    Focus.Y = FMath::Clamp(Focus.Y, 0.0, 64000.0);
    UpdateView();
}

void ABasinHUD::DrawHUD()
{
    Super::DrawHUD();
    if (!Canvas || !PlayerOwner) return;
    const auto* Pawn = Cast<ABasinCameraPawn>(PlayerOwner->GetPawn());
    const ABasinActor* Map = Pawn ? Pawn->GetBasin() : nullptr;
    if (!Map) return;

    const FLinearColor Backdrop(0.012f, 0.029f, 0.043f, 0.92f);
    const FLinearColor Accent(0.40f, 0.86f, 0.64f);
    if (!Map->GetLoadError().IsEmpty())
    {
        DrawText(Map->GetLoadError(), FLinearColor::Red, 24, 32, nullptr, 1.4f);
        return;
    }
    FString Selection = TEXT("Original land cover");
    if (Map->GetLayout() == EBasinLayout::Corridor) Selection = TEXT("A   Riverside parks");
    if (Map->GetLayout() == EBasinLayout::Distributed) Selection = TEXT("B   Distributed parks");
    DrawRect(Backdrop, 20, 18, 318, 75);
    DrawText(TEXT("ECO-NEXUS    /    640 x 640 m"), Accent, 34, 29, nullptr, 1.1f);
    DrawText(Selection, FLinearColor::White, 34, 53, nullptr, 1.4f);
    const float Bottom = Canvas->SizeY - 74.0f;
    DrawRect(Backdrop, 20, Bottom, 514, 58);
    DrawText(TEXT("1  Original      2  Riverside      3  Distributed      F  Housing"),
        FLinearColor::White, 34, Bottom + 8, nullptr, 1.05f);
    DrawText(TEXT("RMB  Orbit     Wheel  Zoom     WASD  Pan     H  Top     R  Reset"),
        Accent, 34, Bottom + 31, nullptr, 1.05f);
}
