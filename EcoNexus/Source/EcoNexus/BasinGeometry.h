#pragma once

// Coordinates are in metres, measured from the south-west corner.
// Both Unreal and the offline exporter sample the same surface.
namespace BasinGeometry
{
    constexpr int Side = 32;
    constexpr double Spacing = 20.0;

    struct Vertex
    {
        double x, y, z;
    };

    struct CellMesh
    {
        Vertex center, sw, se, ne, nw;
    };

    template<class Height>
    CellMesh buildCell(int x, int y, Height heightAt)
    {
        // Take only actual neighbours at the edges. Adjacent faces always
        // sum in the same order, so shared corners are bit-identical.
        const auto corner = [&heightAt](int u, int v) -> Vertex
        {
            double sum = 0.0;
            int count = 0;
            for (int j = v - 1; j <= v; ++j)
            {
                for (int i = u - 1; i <= u; ++i)
                {
                    if (i >= 0 && i < Side && j >= 0 && j < Side)
                    {
                        sum += heightAt(i, j);
                        ++count;
                    }
                }
            }
            return {Spacing * u, Spacing * v, sum / count};
        };

        return {
            {(x + 0.5) * Spacing, (y + 0.5) * Spacing, heightAt(x, y)},
            corner(x, y), corner(x + 1, y),
            corner(x + 1, y + 1), corner(x, y + 1)
        };
    }
}
