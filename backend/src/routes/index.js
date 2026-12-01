import express from "express";
import { createNoteRouter } from "../services/generik/route/index.js";
import adminRoute from "../services/admin/route/index.js";
import authRoute from "../services/auth/route/index.js";
import sendSuccessResponse from "../utils/response.js";
import doaRoute from "../services/doa/route/index.js";
import pool from "../config/database.js";

const router = express.Router();

// Route Generik (Memakai Factory Pattern)
router.use("/peraturan", createNoteRouter("peraturan"));
router.use("/tugas-utama", createNoteRouter("tugas_utama"));
router.use("/tugas-harian", createNoteRouter("tugas_harian"));
router.use("/acara", createNoteRouter("acara"));

// Route Khusus (Fitur Spesifik)
router.use("/admin", adminRoute);
router.use("/auth", authRoute);
router.use("/doa", doaRoute);

router.get("/", (req, res) => {
  return sendSuccessResponse(res, null, "API Catatan Bersama berjalan!");
});

// cron job
router.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok" });
  } catch (err) {
    res.status(500).json({ status: "error", message: err.message });
  }
});

export default router;
