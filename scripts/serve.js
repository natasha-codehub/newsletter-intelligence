'use strict';

require('dotenv/config');
const path = require('path');
const express = require('express');
const { readContext, getRecentIntelligence, appendContent } = require('../lib/sheets');
const { getSuggestedInsights, getInterviewQuestions, generatePosts } = require('../lib/generate');

const PORT = 3000;
const DAYS = 7;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/insights', async (req, res) => {
  try {
    const intelligence = await getRecentIntelligence(DAYS);
    res.json(intelligence);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/suggestions', async (req, res) => {
  try {
    const intelligence = await getRecentIntelligence(DAYS);
    try {
      const suggestions = await getSuggestedInsights(intelligence);
      res.json(suggestions);
    } catch {
      // Gemini failed — fall back to full list so Flow A is always available
      res.json(intelligence);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/questions', async (req, res) => {
  try {
    const { insight } = req.body;
    if (!insight) return res.status(400).json({ error: 'insight is required' });
    const context = await readContext();
    const questions = await getInterviewQuestions(context, insight);
    res.json({ questions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/generate', async (req, res) => {
  try {
    const { insight, questions, answers } = req.body;
    if (!insight || !Array.isArray(questions) || !Array.isArray(answers)) {
      return res.status(400).json({ error: 'insight is required; questions and answers must be arrays' });
    }
    const context = await readContext();
    const { short_post, long_post } = await generatePosts(context, insight, questions, answers);

    const today = new Date().toISOString().slice(0, 10);
    await appendContent({
      date: today,
      question: questions.join(' | '),
      answer: answers.join(' | '),
      short_post,
      long_post,
      topic_tag: insight.source,
      pillar_tag: insight.pillar,
      status: 'Review',
    });

    res.json({ short_post, long_post });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log('\n=== Newsletter Intelligence — Content Generator ===');
  console.log(`Open http://localhost:${PORT} in your browser\n`);
});
