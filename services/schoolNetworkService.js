import SchoolNetwork from "../modules/broadcast/SchoolNetwork.js";

class SchoolNetworkService {
  constructor() {
    this.networks = [];
    this.nextId = 1;
  }

  async registerNetwork({
    name,
    region,
    contact,
    location,
    schoolCount,
    volunteerCount,
    notes,
    tags,
  }) {
    try {
      const network = new SchoolNetwork({
        name: name?.trim() || "Unnamed School Network",
        region: region?.trim() || "Unknown",
        contact,
        location,
        schoolCount: schoolCount || 0,
        volunteerCount: volunteerCount || 0,
        notes,
        tags: tags || [],
      });

      const savedNetwork = await network.save();
      return savedNetwork;
    } catch (error) {
      console.error("Error registering school network:", error);
      throw error;
    }
  }

  async listNetworks(filters = {}) {
    try {
      const query = { isActive: true, ...filters };
      return await SchoolNetwork.find(query).sort({ createdAt: -1 });
    } catch (error) {
      console.error("Error listing school networks:", error);
      throw error;
    }
  }

  async getNetwork(id) {
    try {
      return await SchoolNetwork.findOne({ networkId: id, isActive: true });
    } catch (error) {
      console.error("Error getting school network:", error);
      throw error;
    }
  }

  async updateNetwork(id, updates) {
    try {
      updates.updatedAt = new Date();
      return await SchoolNetwork.findOneAndUpdate({ networkId: id }, updates, {
        new: true,
      });
    } catch (error) {
      console.error("Error updating school network:", error);
      throw error;
    }
  }

  async findNetworksNearLocation(longitude, latitude, maxDistance = 50000) {
    // 50km default
    try {
      return await SchoolNetwork.find({
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [longitude, latitude],
            },
            $maxDistance: maxDistance,
          },
        },
        isActive: true,
      });
    } catch (error) {
      console.error("Error finding nearby school networks:", error);
      throw error;
    }
  }

  async getNetworkStats() {
    try {
      const stats = await SchoolNetwork.aggregate([
        { $match: { isActive: true } },
        {
          $group: {
            _id: null,
            totalNetworks: { $sum: 1 },
            totalSchools: { $sum: "$schoolCount" },
            totalVolunteers: { $sum: "$volunteerCount" },
            regions: { $addToSet: "$region" },
          },
        },
      ]);

      return (
        stats[0] || {
          totalNetworks: 0,
          totalSchools: 0,
          totalVolunteers: 0,
          regions: [],
        }
      );
    } catch (error) {
      console.error("Error getting network stats:", error);
      throw error;
    }
  }
}

export const schoolNetworkService = new SchoolNetworkService();
