const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/authMiddleware");
const controller = require("../controllers/chiefDirectorTaskController");

router.use(protect);

router.get("/my", authorize("chief_director"), controller.getMyTasks);
router.patch("/:id/progress", authorize("chief_director"), controller.updateTaskProgress);
router.post("/:id/submit", authorize("chief_director"), controller.submitTask);

router.post("/founder", authorize("founder"), controller.founderCreateTask);
router.get("/founder", authorize("founder"), controller.founderGetTasks);
router.patch("/founder/:id/review", authorize("founder"), controller.founderReviewTask);
router.patch("/founder/:id/extend", authorize("founder"), controller.founderExtendTask);

module.exports = router;
