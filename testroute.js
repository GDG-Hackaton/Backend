// server/routes/test.routes.js
import { Router } from 'express';
import emailService from '../services/emailService.js';

const router = Router();

router.post('/email', async (req, res) => {
  const { to, subject, message } = req.body;
  
  const result = await emailService.send({
    to: to || 'lelisahailu22@gmail.com',
    subject: subject || 'Reunite Test',
    html: `<div style="font-family:Arial;padding:20px"><h2>🧪 Reunite Test</h2><p>${message || 'Email works!'}</p><hr><small>${new Date().toISOString()}</small></div>`,
  });

  res.json(result);
});

export default router;
