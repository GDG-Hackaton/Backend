import SchoolNetwork from "./SchoolNetwork.js";

class SchoolNetworkController {
  // Get all school networks
  async getAllNetworks(req, res) {
    try {
      const { region, isActive } = req.query;
      const query = {};

      if (region) query.region = region;
      if (isActive !== undefined) query.isActive = isActive === "true";

      const networks = await SchoolNetwork.find(query).sort({ createdAt: -1 });
      res.json({
        success: true,
        data: networks,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Get network by ID
  async getNetworkById(req, res) {
    try {
      const { id } = req.params;
      const network = await SchoolNetwork.findById(id);

      if (!network) {
        return res.status(404).json({ error: "School network not found" });
      }

      res.json({
        success: true,
        data: network,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Create new school network
  async createNetwork(req, res) {
    try {
      const networkData = req.body;

      // Validate required fields
      if (!networkData.name || !networkData.region) {
        return res.status(400).json({
          error: "Name and region are required",
        });
      }

      const network = new SchoolNetwork(networkData);
      await network.save();

      res.status(201).json({
        success: true,
        data: network,
      });
    } catch (error) {
      if (error.code === 11000) {
        res.status(400).json({ error: "Network ID already exists" });
      } else {
        res.status(500).json({ error: error.message });
      }
    }
  }

  // Update network
  async updateNetwork(req, res) {
    try {
      const { id } = req.params;
      const updateData = req.body;

      const network = await SchoolNetwork.findByIdAndUpdate(
        id,
        { ...updateData, updatedAt: new Date() },
        { new: true, runValidators: true },
      );

      if (!network) {
        return res.status(404).json({ error: "School network not found" });
      }

      res.json({
        success: true,
        data: network,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Delete network
  async deleteNetwork(req, res) {
    try {
      const { id } = req.params;
      const network = await SchoolNetwork.findByIdAndDelete(id);

      if (!network) {
        return res.status(404).json({ error: "School network not found" });
      }

      res.json({
        success: true,
        message: "School network deleted successfully",
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Get network statistics
  async getNetworkStats(req, res) {
    try {
      const totalNetworks = await SchoolNetwork.countDocuments({
        isActive: true,
      });
      const totalSchools = await SchoolNetwork.aggregate([
        { $match: { isActive: true } },
        { $group: { _id: null, total: { $sum: "$schoolCount" } } },
      ]);
      const totalVolunteers = await SchoolNetwork.aggregate([
        { $match: { isActive: true } },
        { $group: { _id: null, total: { $sum: "$volunteerCount" } } },
      ]);

      res.json({
        success: true,
        data: {
          totalNetworks,
          coveragePoints: totalSchools[0]?.total || 0,
          activeVolunteers: totalVolunteers[0]?.total || 0,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Find networks near a location
  async findNetworksNearLocation(req, res) {
    try {
      const { lng, lat, maxDistance = 50000 } = req.query; // 50km default

      if (!lng || !lat) {
        return res
          .status(400)
          .json({ error: "Longitude and latitude required" });
      }

      const networks = await SchoolNetwork.find({
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [parseFloat(lng), parseFloat(lat)],
            },
            $maxDistance: parseInt(maxDistance),
          },
        },
        isActive: true,
      });

      res.json({
        success: true,
        data: networks,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
}

export default new SchoolNetworkController();
