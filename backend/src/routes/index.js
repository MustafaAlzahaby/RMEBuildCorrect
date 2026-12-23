const express = require("express");
const authRoutes = require("./authRoutes");
const categoryRoutes = require("./categoryRoutes");
const lessonRoutes = require("./lessonRoutes");
const progressRoutes = require("./progressRoutes");
const userRoutes = require("./userRoutes");
const subdivisionPdfRoutes = require("./subdivisionPdfRoutes");
const submissionRoutes = require("./submissionRoutes");

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/categories", categoryRoutes);
router.use("/lessons", lessonRoutes);
router.use("/notifications",require("./notificationRoutes"));
router.use("/feedback", require("./feedbackRoutes"));
router.use("/progress", progressRoutes);
router.use("/users", userRoutes);
router.use("/subdivision-pdfs", subdivisionPdfRoutes);
router.use("/submissions", submissionRoutes);

module.exports = router;
