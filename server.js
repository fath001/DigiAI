require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cloRoutes = require('./routes/clo');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api', cloRoutes);

// Error Handling Middleware
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.stack);
    res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
