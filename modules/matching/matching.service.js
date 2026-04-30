// export const createMatch = async (payload) => {
//   return { matched: false, payload };
// };
import MatchingEngine from "../modules/matching/matchingEngine.js";
import Case from "../modules/cases/Case.js";

class MatchingService {
  async runMatching(caseId) {
    try {
      const caseData = await Case.findOne({ caseId });

      if (!caseData) {
        throw new Error("Case not found");
      }

      const matches = await MatchingEngine.findMatches(caseData);

      return {
        success: true,
        matches,
      };
    } catch (error) {
      console.error("Matching Service Error:", error);

      return {
        success: false,
        error: error.message,
      };
    }
  }
}

export default new MatchingService();
