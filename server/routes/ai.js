import express from 'express';
import { requireAuth } from '../auth.js';
import { askHrAssistant } from '../ai.js';

const router = express.Router();

router.post('/assistant', requireAuth, async (req, res) => {
  const question = String(req.body?.question || '').trim();
  if (!question) {
    return res.status(400).json({ error: 'Please enter a question for the HR & Payroll Assistant.' });
  }
  if (question.length > 500) {
    return res.status(400).json({ error: 'Question must be 500 characters or fewer.' });
  }

  const result = await askHrAssistant(question, req.user.role);
  res.json(result);
});

export default router;
