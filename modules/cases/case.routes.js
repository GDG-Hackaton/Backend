import express from "express";

const router = express.Router();

router.get("/", (req, res) => res.json({ message: "Cases route placeholder" }));

export default router;
