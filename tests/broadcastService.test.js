import { jest } from "@jest/globals";
import { broadcastService } from "../services/broadcastService.js";
import broadcastRecipientController from "../modules/broadcast/broadcastRecipientController.js";

describe("BroadcastService", () => {
  beforeEach(() => {
    // Reset the service before each test
    broadcastService.platforms = {
      telegram: null,
      sms: null,
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("initialize", () => {
    test("should initialize platform services", async () => {
      await broadcastService.initialize();

      expect(broadcastService.platforms.telegram).toBeDefined();
      expect(broadcastService.platforms.sms).toBeDefined();
    });
  });

  describe("getStats", () => {
    test("should return platform connection stats", () => {
      const stats = broadcastService.getStats();

      expect(stats).toHaveProperty("platforms");
      expect(stats).toHaveProperty("telegramConnected");
      expect(stats).toHaveProperty("smsConnected");
    });
  });

  describe("broadcastMessage", () => {
    test("should reject unsupported platforms", async () => {
      await expect(
        broadcastService.broadcastMessage("push", "test message", "case123"),
      ).rejects.toThrow("Unsupported platform: push");
    });

    test('should broadcast to all platforms when platform is "all"', async () => {
      broadcastService.platforms = {
        telegram: {},
        sms: {},
      };

      jest
        .spyOn(broadcastRecipientController, "getRecipients")
        .mockResolvedValue([{ _id: "1", identifier: "demo-target" }]);
      jest
        .spyOn(broadcastRecipientController, "updateRecipient")
        .mockResolvedValue({});
      jest
        .spyOn(broadcastService, "sendToPlatformRecipients")
        .mockResolvedValue([{ success: true }]);

      const result = await broadcastService.broadcastMessage(
        "all",
        "test message",
        "case123",
      );

      expect(result.totalPlatforms).toBe(2);
      expect(broadcastService.sendToPlatformRecipients).toHaveBeenCalledTimes(2);
    });
  });
});
