import React, { useState } from 'react';
import { Sparkles, Send } from 'lucide-react';
import { apiRequest } from '../api.js';

const QUICK_PROMPTS = [
  'What is our estimated payroll cost this month?',
  'Summarize pending leave approvals and impact.',
  'Are there any attendance anomalies or absences today?',
  'Show department headcount breakdown.',
];

export default function AiAssistantView() {
  const [messages, setMessages] = useState([
    {
      role: 'ai',
      provider: 'AttendPay Insights Engine',
      text: 'Hello! I can summarize live headcount, today’s attendance, pending leave requests, and monthly demo payroll estimates directly from your database. Choose a quick prompt or ask a question below.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  async function sendQuestion(text) {
    const q = (text ?? input).trim();
    if (!q || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const res = await apiRequest('/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          provider: res.provider_label,
          text: res.answer,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          provider: 'Error',
          text: `Unable to fetch insight: ${err.message}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Sparkles size={18} color="#4f46e5" /> AI HR &amp; Payroll Assistant
          </h3>
          <p className="page-subtitle">
            Uses Gemini API when <code>GEMINI_API_KEY</code> is configured on the server; otherwise runs a clearly labelled rule-based demo assistant.
          </p>
        </div>
      </div>

      <div className="toolbar" style={{ marginBottom: '1rem' }}>
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            className="btn btn-secondary btn-sm"
            type="button"
            disabled={loading}
            onClick={() => sendQuestion(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="chat-messages">
        {messages.map((m, idx) => (
          <div key={idx} className={`chat-bubble ${m.role === 'user' ? 'chat-user' : 'chat-ai'}`}>
            {m.provider && (
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#4f46e5', marginBottom: '0.25rem' }}>
                {m.provider}
              </div>
            )}
            {m.text}
          </div>
        ))}
        {loading && <div className="chat-bubble chat-ai">Analyzing live attendance &amp; payroll data...</div>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion();
        }}
        className="toolbar"
        style={{ marginTop: '1rem', flexWrap: 'nowrap' }}
      >
        <input
          className="input"
          placeholder="Ask about payroll estimate, absences, pending leaves..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="btn btn-primary" type="submit" disabled={loading || !input.trim()}>
          <Send size={16} /> Ask
        </button>
      </form>
    </div>
  );
}
