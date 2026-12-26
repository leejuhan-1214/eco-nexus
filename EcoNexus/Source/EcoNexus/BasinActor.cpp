#include "BasinActor.h"

#include "BasinGeometry.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "ProceduralMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
constexpr int32 Width = BasinGeometry::Side;
constexpr int32 StartI = 58;
constexpr int32 StartJ = 42;
constexpr int32 CellCount = Width * Width;

enum ESurface { Urban, Home, Grass, NewGreen, Crop, Road, River, Earth, SurfaceCount };
const FColor SurfaceColors[] = {
    {182, 181, 169}, {212, 196, 163}, {144, 181, 110}, {97, 161, 92},
    {208, 176, 91}, {69, 80, 88}, {53, 151, 184}, {121, 97, 76}
};

enum EModel { Wall, Roof, Window, Trunk, Crown, DarkCrown, RoadStripe, ModelCount };
const FColor ModelColors[] = {
    {238, 231, 211}, {163, 86, 60}, {66, 91, 104}, {109, 78, 53},
    {72, 144, 88}, {44, 112, 81}, {241, 231, 182}
};
static_assert(UE_ARRAY_COUNT(SurfaceColors) == SurfaceCount);
static_assert(UE_ARRAY_COUNT(ModelColors) == ModelCount);

FVector ToCentimeters(const BasinGeometry::Vertex& Point)
{
    // In the UE top view, east is +X and north is -Y. Keep the source
    // geometry south-origin and reflect exactly once at the render boundary.
    constexpr double Extent = BasinGeometry::Side * BasinGeometry::Spacing;
    return FVector(Point.x, Extent - Point.y, Point.z) * 100.0;
}

struct FSurfaceMesh
{
    TArray<FVector> Points;
    TArray<FVector> Normals;
    TArray<int32> Indices;

    // Reflecting north reverses the original triangle winding.
    void Triangle(const FVector& A, const FVector& B, const FVector& C)
    {
        const int32 First = Points.Num();
        const FVector Normal = FVector::CrossProduct(B - A, C - A).GetSafeNormal();
        Points.Append({A, B, C});
        Normals.Append({Normal, Normal, Normal});
        Indices.Append({First, First + 2, First + 1});
    }

    void Edge(const FVector& A, const FVector& B)
    {
        const FVector ABase(A.X, A.Y, -1200.0);
        const FVector BBase(B.X, B.Y, -1200.0);
        Triangle(A, B, BBase);
        Triangle(A, BBase, ABase);
    }
};

ESurface SurfaceFor(const FBasinCell& Cell, bool bGreen)
{
    if (bGreen) return NewGreen;
    if (Cell.bResidential) return Home;
    if (Cell.Cover == TEXT("river")) return River;
    if (Cell.Cover == TEXT("road")) return Road;
    if (Cell.Cover == TEXT("crop")) return Crop;
    if (Cell.Cover == TEXT("grass")) return Grass;
    return Urban;
}
}

ABasinActor::ABasinActor()
{
    Terrain = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Terrain"));
    SetRootComponent(Terrain);
    Terrain->SetCollisionEnabled(ECollisionEnabled::NoCollision);

    static ConstructorHelpers::FObjectFinder<UMaterialInterface> Material(
        TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(
        TEXT("/Engine/BasicShapes/Cube.Cube"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(
        TEXT("/Engine/BasicShapes/Sphere.Sphere"));
    BaseMaterial = Material.Object;

    const FName Names[] = {
        TEXT("Walls"), TEXT("Roofs"), TEXT("Windows"), TEXT("Trunks"),
        TEXT("Crowns"), TEXT("DarkCrowns"), TEXT("RoadStripes")
    };
    for (int32 Index = 0; Index < ModelCount; ++Index)
    {
        auto* Mesh = CreateDefaultSubobject<UInstancedStaticMeshComponent>(Names[Index]);
        Mesh->SetupAttachment(Terrain);
        const bool bRound = Index == Crown || Index == DarkCrown;
        Mesh->SetStaticMesh(bRound ? Sphere.Object : Cube.Object);
        Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Models.Add(Mesh);
    }

    auto* Sun = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Key"));
    Sun->SetupAttachment(Terrain);
    Sun->SetMobility(EComponentMobility::Movable);
    Sun->SetRelativeRotation(FRotator(-52.0, -30.0, 0.0));
    Sun->SetIntensity(3.0f);
    auto* Fill = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Fill"));
    Fill->SetupAttachment(Terrain);
    Fill->SetMobility(EComponentMobility::Movable);
    Fill->SetRelativeRotation(FRotator(-38.0, 145.0, 0.0));
    Fill->SetCastShadows(false);
    Fill->SetLightColor(FLinearColor(0.76f, 0.86f, 1.0f));
    Fill->SetIntensity(1.3f);
}

bool ABasinActor::LoadMap()
{
    const FString Path = FPaths::ProjectContentDir() / TEXT("MapData/terrain.csv");
    TArray<FString> Lines;
    if (!FFileHelper::LoadFileToStringArray(Lines, *Path) || Lines.Num() != CellCount + 1)
    {
        LoadError = TEXT("Expected 1024 cells in Content/MapData/terrain.csv");
        return false;
    }
    if (Lines[0] != TEXT("i,j,elevation_m,land_type,impervious_fraction,manning_n,ksat_mm_h,residential,green_a,green_b"))
    {
        LoadError = TEXT("Unexpected terrain.csv columns");
        return false;
    }

    Cells.SetNum(CellCount);
    for (int32 Index = 0; Index < CellCount; ++Index)
    {
        TArray<FString> Fields;
        Lines[Index + 1].ParseIntoArray(Fields, TEXT(","), false);
        FBasinCell& Cell = Cells[Index];
        if (Fields.Num() != 10 ||
            Fields[0] != FString::FromInt(StartI + Index % Width) ||
            Fields[1] != FString::FromInt(StartJ + Index / Width) ||
            !LexTryParseString(Cell.ElevationM, *Fields[2]) || !FMath::IsFinite(Cell.ElevationM))
        {
            LoadError = FString::Printf(TEXT("Invalid terrain.csv line %d"), Index + 2);
            return false;
        }
        Cell.Cover = FName(*Fields[3]);
        Cell.bResidential = Fields[7] == TEXT("1");
        Cell.bCorridor = Fields[8] == TEXT("1");
        Cell.bDistributed = Fields[9] == TEXT("1");
    }
    return true;
}

void ABasinActor::BeginPlay()
{
    Super::BeginPlay();
    if (!LoadMap())
    {
        UE_LOG(LogTemp, Error, TEXT("%s"), *LoadError);
        return;
    }
    if (!BaseMaterial)
    {
        LoadError = TEXT("Missing /Engine/BasicShapes/BasicShapeMaterial");
        UE_LOG(LogTemp, Error, TEXT("%s"), *LoadError);
        return;
    }
    const auto MakeMaterial = [this](const FColor& Color)
    {
        auto* Instance = UMaterialInstanceDynamic::Create(BaseMaterial, this);
        Instance->SetVectorParameterValue(TEXT("Color"), FLinearColor::FromSRGBColor(Color));
        return Instance;
    };
    for (int32 Index = 0; Index < SurfaceCount; ++Index)
    {
        Terrain->SetMaterial(Index, MakeMaterial(SurfaceColors[Index]));
    }
    for (int32 Index = 0; Index < ModelCount; ++Index)
    {
        Models[Index]->SetMaterial(0, MakeMaterial(ModelColors[Index]));
    }
    BuildScene();
}

void ABasinActor::SetLayout(EBasinLayout NewLayout)
{
    if (Layout != NewLayout && LoadError.IsEmpty() && Cells.Num() == CellCount)
    {
        Layout = NewLayout;
        BuildScene();
    }
}

void ABasinActor::BuildScene()
{
    FSurfaceMesh Sections[SurfaceCount];
    TArray<FTransform> Instances[ModelCount];
    const auto Height = [this](int X, int Y) { return Cells[Y * Width + X].ElevationM; };

    for (int32 Index = 0; Index < Cells.Num(); ++Index)
    {
        const int32 X = Index % Width;
        const int32 Y = Index / Width;
        const FBasinCell& Cell = Cells[Index];
        const bool bGreen = (Layout == EBasinLayout::Corridor && Cell.bCorridor)
            || (Layout == EBasinLayout::Distributed && Cell.bDistributed);
        const ESurface Surface = SurfaceFor(Cell, bGreen);
        const BasinGeometry::CellMesh Patch = BasinGeometry::buildCell(X, Y, Height);
        const FVector Center = ToCentimeters(Patch.center);
        const FVector SW = ToCentimeters(Patch.sw);
        const FVector SE = ToCentimeters(Patch.se);
        const FVector NE = ToCentimeters(Patch.ne);
        const FVector NW = ToCentimeters(Patch.nw);
        FSurfaceMesh& Section = Sections[Surface];
        Section.Triangle(Center, SW, NW);
        Section.Triangle(Center, NW, NE);
        Section.Triangle(Center, NE, SE);
        Section.Triangle(Center, SE, SW);
        if (X == 0) Sections[Earth].Edge(NW, SW);
        if (Y == 0) Sections[Earth].Edge(SW, SE);
        if (X == Width - 1) Sections[Earth].Edge(SE, NE);
        if (Y == Width - 1) Sections[Earth].Edge(NE, NW);

        // Engine basic shapes are one metre across. Offsets are in metres too.
        const auto Place = [&Instances, &Center](EModel Slot, FVector Offset, FVector Size)
        {
            Instances[Slot].Emplace(FQuat::Identity, Center + Offset * 100.0, Size);
        };
        FRandomStream Random(42 + Index);
        const bool bFixedBlock = Cell.Cover == TEXT("urban") && !Cell.bCorridor
            && !Cell.bDistributed && (X * 7 + Y * 11) % 3 != 0;
        if (Cell.bResidential || bFixedBlock)
        {
            const int32 Floors = Cell.bResidential ? Random.RandRange(2, 6) : Random.RandRange(1, 3);
            const double H = Floors * 3.2;
            Place(Wall, FVector(0, 0, H / 2.0 - 0.5), FVector(11, 12, H + 1.0));
            Place(Roof, FVector(0, 0, H + 0.25), FVector(11.8, 12.8, 0.5));
            for (int32 Floor = 0; Floor < Floors; ++Floor)
            {
                Place(Window, FVector(0, 0, 1.8 + Floor * 3.2), FVector(11.08, 12.08, 1.1));
            }
        }
        else if (bGreen || Surface == Grass)
        {
            const int32 Count = bGreen ? 4 : (Random.FRand() < 0.4f ? 1 : 0);
            for (int32 Tree = 0; Tree < Count; ++Tree)
            {
                const double DX = (Tree % 2 ? 4.0 : -4.0) + Random.FRandRange(-2.0f, 2.0f);
                const double DY = (Tree / 2 ? 4.0 : -4.0) + Random.FRandRange(-2.0f, 2.0f);
                const double H = Random.FRandRange(4.5f, 7.5f);
                Place(Trunk, FVector(DX, DY, 1), FVector(0.6, 0.6, 7));
                Place(Tree % 2 ? DarkCrown : Crown, FVector(DX, DY, H * 0.72), FVector(5, 5, H));
            }
        }
        else if (Surface == Road)
        {
            const bool bAlongX = (X > 0 && Cells[Index - 1].Cover == TEXT("road"))
                || (X + 1 < Width && Cells[Index + 1].Cover == TEXT("road"));
            Place(RoadStripe, FVector(0, 0, 0.08), bAlongX ? FVector(6, 0.45, 0.1) : FVector(0.45, 6, 0.1));
        }
    }

    Terrain->ClearAllMeshSections();
    for (int32 Index = 0; Index < SurfaceCount; ++Index)
    {
        const FSurfaceMesh& Section = Sections[Index];
        if (!Section.Points.IsEmpty())
        {
            Terrain->CreateMeshSection(Index, Section.Points, Section.Indices, Section.Normals,
                TArray<FVector2D>(), TArray<FColor>(), TArray<FProcMeshTangent>(), false);
        }
    }
    for (int32 Index = 0; Index < ModelCount; ++Index)
    {
        Models[Index]->ClearInstances();
        if (!Instances[Index].IsEmpty())
        {
            Models[Index]->AddInstances(Instances[Index], false, false, false);
        }
    }
}
