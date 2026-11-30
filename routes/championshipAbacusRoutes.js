
const express = require("express");
const router = express.Router();

const {
  importAbacusQuestions,
  getAbacusQuestions,
  getAbacusQuestionCount,
  startAbacusTest,
  getCurrentAbacusQuestion,
  submitAbacusAnswerAndNext,
  finishAbacusTest,
  getFounderAbacusResults,
  checkAbacusTestStatus,
  getMyAbacusPerformance,
deleteAbacusAttempt
  
} = require("../controllers/championshipAbacusController");

const {
  protect,
  authorize,
  requireChampionshipParticipant
} = require("../middleware/authMiddleware");

// Import questions - Founder/Admin only
router.post(
  "/import",
  protect,
  authorize("founder", "admin"),
  importAbacusQuestions
);

// Get question count
router.get(
  "/count",
  protect,
  authorize("founder", "admin"),
  getAbacusQuestionCount
);

// Get questions (correct answers excluded)
router.get(
  "/questions",
  protect,
  authorize("founder", "admin"),
  getAbacusQuestions
);

// Start Abacus test - logged-in championship participant
router.post(
  "/start",
  protect,
  requireChampionshipParticipant,
  startAbacusTest
);


// Get current question
router.post(
  "/current-question",
  protect,
  requireChampionshipParticipant,
  getCurrentAbacusQuestion
);

// Submit answer and permanently move to next question
router.post(
  "/next",
  protect,
  requireChampionshipParticipant,
  submitAbacusAnswerAndNext
);

// Finish Abacus test and save results
// Finish Abacus test and save results
router.post(
  "/finish",
  protect,
  requireChampionshipParticipant,
  finishAbacusTest
);

// Founder/Admin - View all Abacus results
router.get(
  "/founder-results",
  protect,
  authorize("founder", "admin"),
  getFounderAbacusResults
);

// Founder/Admin - Delete Abacus attempt
router.delete(
  "/delete-attempt/:attemptId",
  protect,
  authorize("founder", "admin"),
  deleteAbacusAttempt
);

router.get(
    "/status",
    protect,
    requireChampionshipParticipant,
    checkAbacusTestStatus
);

router.get(
    "/my-performance",
    protect,
    requireChampionshipParticipant,
    getMyAbacusPerformance
);

module.exports = router;
