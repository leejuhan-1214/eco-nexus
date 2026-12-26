#include "../Source/EcoNexus/BasinGeometry.h"

#include <array>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>

using namespace BasinGeometry;

int main(int argc, char** argv)
try
{
    if (argc != 2)
        throw std::runtime_error("Usage: export_surface Content/MapData/terrain.csv");
    std::ifstream input(argv[1]);
    std::string line;
    if (!std::getline(input, line) || line.find("i,j,elevation_m,") != 0)
        throw std::runtime_error("Missing or invalid terrain.csv");

    std::array<double, Side * Side> heights{};
    for (int k = 0; k < Side * Side; ++k)
    {
        if (!std::getline(input, line))
            throw std::runtime_error("Incomplete terrain.csv");
        std::istringstream row(line);
        int i, j;
        char delimiter1, delimiter2;
        if (!(row >> i >> delimiter1 >> j >> delimiter2 >> heights[k]) ||
            delimiter1 != ',' || delimiter2 != ',' || !std::isfinite(heights[k]) ||
            i != 58 + k % Side || j != 42 + k / Side)
            throw std::runtime_error("Invalid cell at index " + std::to_string(k));
    }
    if (std::getline(input, line) && !line.empty())
        throw std::runtime_error("Unexpected extra row");

    const auto elevation = [&heights](int x, int y) { return heights.at(y * Side + x); };
    std::cout << std::setprecision(15) << "[";
    for (int k = 0; k < Side * Side; ++k)
    {
        int x = k % Side;
        int y = k / Side;
        CellMesh mesh = buildCell(x, y, elevation);
        if (k > 0)
            std::cout << ",\n";
        std::cout << "[";
        const char* separator = "";
        for (const auto& p : {mesh.center, mesh.sw, mesh.se, mesh.ne, mesh.nw})
        {
            std::cout << separator << p.x << "," << p.y << "," << p.z;
            separator = ",";
        }
        std::cout << "]";
    }
    std::cout << "]\n";
    return 0;
}
catch (const std::exception& error)
{
    std::cerr << error.what() << '\n';
    return 1;
}
