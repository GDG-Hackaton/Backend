# Reunite

A platform for reuniting missing persons using AI and community collaboration.

## What it does

- Reports missing persons cases
- Uses AI to extract and structure case information
- Matches similar reports using intelligent scoring
- Sends real-time alerts to community networks
- Enables search and discovery of cases

## Project Structure

```
reunite-ai/
├── server/
│   ├── config/
│   ├── modules/
│   │   ├── auth/
│   │   ├── cases/
│   │   ├── matching/
│   │   ├── ai/
│   │   ├── search/
│   │   ├── realtime/
│   │   └── broadcast/
│   ├── middleware/
│   ├── utils/
│   ├── app.js
│   └── server.js
├── tests/
├── package.json
└── .env
```

## Tech Stack

- Node.js + Express
- MongoDB + Mongoose
- Zod (validation)
- Socket.io (real-time updates)
- BullMQ + Redis (background jobs)
- JWT Authentication
- Winston logging

## Key Features

- AI-powered case extraction
- Intelligent matching engine
- Real-time alerts system
- Community-based reporting
- Scalable backend architecture
- Face recognition integration
- SMS alert system
- Advanced geolocation matching
- Offline reporting system
- Automated social distribution system
- Multi-platform alert broadcasting
- Cross-platform notification engine

## Setup

### 1. Install dependencies
npm install

### 2. Setup environment variables
Create `.env` file:

MONGO_URI=your_mongodb_uri
PORT=5500
and more found in config/env.js

### 3. Run server
npm run dev
