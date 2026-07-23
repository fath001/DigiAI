const { GoogleGenerativeAI } = require('@google/generative-ai');

/**
 * Sends the question and CLOs to Google AI Studio and retrieves the mapped CLO.
 * 
 * @param {string} question 
 * @param {Array} clos 
 * @returns {Object} JSON object containing matchedCLO, confidence, and reason
 */
async function getCLOMapping(question, clos) {
    try {
        const cloListString = clos.map(c => `${c.id}: ${c.description}`).join('\n');

        const prompt = `You are an Educational Assessment Expert. Select ALL best matching CLO(s) for this question. A question may match ONE or MULTIPLE CLOs. Return ONLY a JSON object with no other text.

Question: ${question}

CLOs:
${cloListString}

Respond with ONLY this exact JSON format, nothing else before or after:
{"matchedClos":["<CLO_ID_1>","<CLO_ID_2>"],"confidence":0.9,"reason":"short reason"}`;

        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const model = genAI.getGenerativeModel({ 
            model: 'gemini-flash-latest',
            generationConfig: { 
                temperature: 0.1,
                maxOutputTokens: 1024
            }
        });

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const responseText = response.text();

        console.log('AI raw response:', responseText);

        // Extract JSON from the response - handle any wrapping text the model adds
        const parsedResult = extractJSON(responseText);
        
        if (!parsedResult) {
            throw new Error('AI did not return a valid response');
        }

        // Normalize matchedClos array and matchedCLO string
        let matchedClos = [];
        if (Array.isArray(parsedResult.matchedClos)) {
            matchedClos = parsedResult.matchedClos;
        } else if (Array.isArray(parsedResult.matchedCLO)) {
            matchedClos = parsedResult.matchedCLO;
        } else if (parsedResult.matchedCLO) {
            matchedClos = [parsedResult.matchedCLO];
        }

        return {
            matchedClos,
            matchedCLO: matchedClos[0] || '',
            confidence: parsedResult.confidence || 0.9,
            reason: parsedResult.reason || ''
        };
    } catch (error) {
        console.error('Error generating content with AI:', error);
        throw error;
    }
}

/**
 * Robustly extracts a JSON object from AI text that may contain extra text,
 * markdown fences, or truncated output.
 */
function extractJSON(text) {
    // Step 1: Strip markdown code fences
    let cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    
    // Step 2: Try to find a JSON object in the text using brace matching
    const startIdx = cleaned.indexOf('{');
    if (startIdx === -1) {
        return extractByRegex(text);
    }
    
    // Find the matching closing brace
    let braceCount = 0;
    let endIdx = -1;
    for (let i = startIdx; i < cleaned.length; i++) {
        if (cleaned[i] === '{') braceCount++;
        if (cleaned[i] === '}') braceCount--;
        if (braceCount === 0) {
            endIdx = i;
            break;
        }
    }
    
    let jsonStr;
    if (endIdx !== -1) {
        jsonStr = cleaned.substring(startIdx, endIdx + 1);
    } else {
        jsonStr = cleaned.substring(startIdx);
        const lastQuote = jsonStr.lastIndexOf('"');
        if (lastQuote > 0) {
            jsonStr = jsonStr.substring(0, lastQuote + 1) + '}';
        }
    }
    
    try {
        return JSON.parse(jsonStr);
    } catch (e) {
        console.error('JSON.parse failed on extracted string:', jsonStr);
        return extractByRegex(text);
    }
}

/**
 * Last-resort extraction using regex to pull matchedCLO / matchedClos from any text.
 */
function extractByRegex(text) {
    const arrMatch = text.match(/"matchedClos"\s*:\s*\[(.*?)\]/);
    if (arrMatch) {
        const ids = arrMatch[1].match(/"([^"]+)"/g)?.map(s => s.replace(/"/g, '')) || [];
        return { matchedClos: ids, matchedCLO: ids[0] };
    }
    const idMatch = text.match(/"matchedCLO"\s*:\s*"([^"]+)"/);
    if (idMatch) {
        return { matchedClos: [idMatch[1]], matchedCLO: idMatch[1] };
    }
    return null;
}

/**
 * Formats a rich question object (containing assessment, item context, leadIn, subQuestions, options)
 * into a structured text prompt for the AI model.
 */
function formatQuestionPrompt(qData) {
    if (!qData) return '';
    if (typeof qData === 'string') return qData;
    
    let parts = [];
    if (qData.assessment) {
        if (qData.assessment.program) parts.push(`Assessment Program: ${qData.assessment.program}`);
        if (qData.assessment.course) parts.push(`Assessment Course: ${qData.assessment.course}`);
    }
    if (qData.item) {
        if (qData.item.program) parts.push(`Item Program: ${qData.item.program}`);
        if (qData.item.course) parts.push(`Item Course: ${qData.item.course}`);
        if (qData.item.subject) parts.push(`Subject: ${qData.item.subject}`);
        if (qData.item.topic) parts.push(`Topic: ${qData.item.topic}`);
        if (qData.item.question) parts.push(`Question: ${qData.item.question}`);
        if (qData.item.leadIn) parts.push(`Lead-in: ${qData.item.leadIn}`);
        if (Array.isArray(qData.item.subQuestions) && qData.item.subQuestions.length) {
            parts.push(`Sub-questions:\n${qData.item.subQuestions.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
        }
        if (Array.isArray(qData.item.options) && qData.item.options.length) {
            parts.push(`Options:\n${qData.item.options.map((o, i) => `- ${o}`).join('\n')}`);
        }
    }
    return parts.length > 0 ? parts.join('\n\n') : (qData.question || JSON.stringify(qData));
}

/**
 * Processes a batch array of question items in ONE single Gemini API call
 * to avoid 429 rate limit errors and accurately map multiple CLOs.
 * Retries with exponential backoff on 429 errors.
 */
async function getBatchCLOMapping(questions) {
    if (!questions || !questions.length) return [];

    // Collect available CLO list from the questions payload
    const clos = questions[0]?.clos || [];
    const cloListString = clos.map(c => `- CLO ID: "${c.id}" | Description: ${c.description}`).join('\n');

    const formattedQuestions = questions.map((q, idx) => {
        const qId = q.questionId || q.id || (q.item && q.item.id) || `q_${idx}`;
        const promptText = formatQuestionPrompt(q);
        return `Question ${idx + 1} (questionId: "${qId}"):\n${promptText}`;
    }).join('\n\n-------------------\n\n');

    const prompt = `You are an Educational Assessment Expert. Select ALL best matching CLO(s) for EACH of the given questions. A question may match ONE or MULTIPLE CLOs depending on its content.

CLOs Available:
${cloListString}

Questions to evaluate:
${formattedQuestions}

Respond with ONLY a valid JSON object in this exact structure, with no markdown formatting or extra text:
{
  "results": [
    {
      "questionId": "<exact questionId from above>",
      "matchedClos": ["<exact CLO ID from above>"],
      "confidence": 0.95,
      "reason": "Brief reason for matching"
    }
  ]
}`;

    const MAX_RETRIES = 3;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            const model = genAI.getGenerativeModel({ 
                model: 'gemini-flash-latest',
                generationConfig: { 
                    temperature: 0.1,
                    maxOutputTokens: 2048
                }
            });

            const result = await model.generateContent(prompt);
            const response = await result.response;
            const responseText = response.text();

            console.log('AI Batch raw response:', responseText);

            const parsedResult = extractJSON(responseText);
            if (parsedResult && Array.isArray(parsedResult.results)) {
                return parsedResult.results.map(res => ({
                    questionId: res.questionId,
                    matchedClos: Array.isArray(res.matchedClos) ? res.matchedClos : (res.matchedCLO ? [res.matchedCLO] : []),
                    matchedCLO: Array.isArray(res.matchedClos) && res.matchedClos.length ? res.matchedClos[0] : (res.matchedCLO || ''),
                    confidence: res.confidence || 0.9,
                    reason: res.reason || ''
                }));
            } else if (parsedResult && (parsedResult.matchedClos || parsedResult.matchedCLO)) {
                const qId = questions[0]?.questionId || questions[0]?.id;
                const matchedClos = Array.isArray(parsedResult.matchedClos) ? parsedResult.matchedClos : (parsedResult.matchedCLO ? [parsedResult.matchedCLO] : []);
                return [{
                    questionId: qId,
                    matchedClos,
                    matchedCLO: matchedClos[0] || '',
                    confidence: parsedResult.confidence || 0.9,
                    reason: parsedResult.reason || ''
                }];
            }
            
            throw new Error('AI response did not contain a valid results array');
        } catch (err) {
            const is429 = err.status === 429 || (err.message && err.message.includes('429'));
            if (is429 && attempt < MAX_RETRIES) {
                // Parse retry delay from error details if available
                let waitSec = 15 * attempt; // Default: 15s, 30s, 45s
                try {
                    const retryInfo = err.errorDetails?.find(d => d.retryDelay);
                    if (retryInfo?.retryDelay) {
                        const parsed = parseFloat(retryInfo.retryDelay);
                        if (!isNaN(parsed) && parsed > 0) waitSec = Math.ceil(parsed) + 2;
                    }
                } catch (_) {}
                console.log(`Rate limited (429). Retry ${attempt}/${MAX_RETRIES} after ${waitSec}s...`);
                await new Promise(resolve => setTimeout(resolve, waitSec * 1000));
                continue;
            }
            console.error('Error in batch AI content generation (all retries exhausted):', err.message || err);
            // Return empty matchedClos for each question — do NOT assign a default CLO
            return questions.map(q => ({
                questionId: q.questionId || q.id || (q.item && q.item.id),
                matchedClos: [],
                matchedCLO: '',
                confidence: 0,
                reason: 'AI service temporarily unavailable (rate limited). Please try again later.'
            }));
        }
    }
}

module.exports = {
    getCLOMapping,
    getBatchCLOMapping
};

