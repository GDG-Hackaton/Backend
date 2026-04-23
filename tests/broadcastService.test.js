import { broadcastService } from "../services/broadcastService.js";

describe("BroadcastService", () => {
  beforeEach(() => {
    // Reset the service before each test
    broadcastService.platforms = {
      telegram: null,
      whatsapp: null,
      sms: null,
    };
  });

  describe("initialize", () => {
    test("should initialize platform services", async () => {
      await broadcastService.initialize();

      expect(broadcastService.platforms.telegram).toBeDefined();
      expect(broadcastService.platforms.whatsapp).toBeDefined();
      expect(broadcastService.platforms.sms).toBeDefined();
    });
  });

  describe("getStats", () => {
    test("should return platform connection stats", () => {
      const stats = broadcastService.getStats();

      expect(stats).toHaveProperty("platforms");
      expect(stats).toHaveProperty("telegramConnected");
      expect(stats).toHaveProperty("whatsappConnected");
      expect(stats).toHaveProperty("smsConnected");
    });
  });

  describe("broadcastMessage", () => {
    test("should handle unsupported platform", async () => {
      await expect(
        broadcastService.broadcastMessage(
          "facebook",
          "test message",
          "case123",
        ),
      ).rejects.toThrow("Unsupported platform: facebook");
    });

    test('should broadcast to all platforms when platform is "all"', async () => {
      // Mock the sendToPlatform method
      jest
        .spyOn(broadcastService, "sendToPlatform")
        .mockResolvedValue({ success: true });

      const result = await broadcastService.broadcastMessage(
        "all",
        "test message",
        "case123",
      );

      expect(result.totalPlatforms).toBe(3);
      expect(broadcastService.sendToPlatform).toHaveBeenCalledTimes(3);
    });
  });
});
