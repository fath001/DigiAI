const express = require('express');
const router = express.Router();
const { getCLOMapping, getBatchCLOMapping } = require('../services/vertex');

router.post('/clo-map', async (req, res) => {
    try {
        if (req.body.questions && Array.isArray(req.body.questions)) {
            const results = await getBatchCLOMapping(req.body.questions);
            return res.json({ results });
        }

        const { question, clos } = req.body;

        // Validation for single question
        if (!question || typeof question !== 'string') {
            return res.status(400).json({ error: "Missing or invalid 'question' or 'questions' in request body." });
        }

        if (!clos || !Array.isArray(clos) || clos.length === 0) {
            return res.status(400).json({ error: "Missing or invalid 'clos' array in request body." });
        }

        // Call Vertex AI Service
        const aiResponse = await getCLOMapping(question, clos);

        // Return JSON from AI directly to frontend
        return res.json(aiResponse);
        
    } catch (error) {
        console.error('Error in /clo-map route:', error);
        return res.status(500).json({ error: 'Failed to process CLO mapping request.' });
    }
});

module.exports = router;
