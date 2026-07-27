# digi-ai

`digi-ai` is a small Node.js/Express backend service for mapping assessment questions to Course Learning Outcomes (CLOs) using Google's Gemini API.

The API accepts either a single question or a batch of questions, sends the question content and available CLOs to Gemini, and returns the best matching CLO IDs with a confidence score and short reason.

## Tech Stack

- Node.js
- Express.js
- Google Generative AI SDK
- dotenv
- CORS

## Project Structure

```text
.
|-- server.js              # Express server setup
|-- routes/
|   `-- clo.js             # CLO mapping API route
|-- services/
|   `-- vertex.js          # Gemini prompt and response handling
|-- package.json           # Scripts and dependencies
`-- .env                   # Local environment variables
```

## Requirements

- Node.js 18 or newer
- npm
- A Gemini API key

## Environment Variables

Create a `.env` file in the project root:

```env
PORT=3000
GEMINI_API_KEY=your_gemini_api_key_here
```

`PORT` is optional. If it is not set, the server runs on port `3000`.

## Install Dependencies

```bash
npm install
```

## Run the Project

Start the server:

```bash
npm start
```

Run in development mode with Node watch:

```bash
npm run dev
```

After starting, the API will be available at:

```text
http://localhost:3000
```

## API Endpoint

### Map CLOs

```http
POST /api/clo-map
```

### Single Question Request

```json
{
  "question": "Explain the difference between formative and summative assessment.",
  "clos": [
    {
      "id": "CLO1",
      "description": "Understand key concepts in educational assessment."
    },
    {
      "id": "CLO2",
      "description": "Apply assessment methods in classroom contexts."
    }
  ]
}
```

### Single Question Response

```json
{
  "matchedClos": ["CLO1"],
  "matchedCLO": "CLO1",
  "confidence": 0.9,
  "reason": "The question asks about core assessment concepts."
}
```

### Batch Question Request

```json
{
  "questions": [
    {
      "questionId": "q1",
      "question": "Explain the difference between formative and summative assessment.",
      "clos": [
        {
          "id": "CLO1",
          "description": "Understand key concepts in educational assessment."
        },
        {
          "id": "CLO2",
          "description": "Apply assessment methods in classroom contexts."
        }
      ]
    }
  ]
}
```

### Batch Question Response

```json
{
  "results": [
    {
      "questionId": "q1",
      "matchedClos": ["CLO1"],
      "matchedCLO": "CLO1",
      "confidence": 0.95,
      "reason": "The question matches the CLO about assessment concepts."
    }
  ]
}
```

## Notes

- Do not commit `.env` or credential files.
- The service expects CLO objects to include `id` and `description`.
- Batch requests use one Gemini API call for multiple questions to reduce rate limit issues.

