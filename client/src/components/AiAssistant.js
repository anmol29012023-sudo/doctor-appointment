import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import '../style/aiAssistant.css';

const DEFAULT_GUEST_SUGGESTIONS = [
  'Available doctors',
  'Cardiology doctors',
  'Doctor fees',
  'How to book?',
  'Promo code'
];

const DEFAULT_USER_SUGGESTIONS = [
  'Show my appointments',
  'Available doctors',
  'Next appointment',
  'How to book?',
  'Promo code'
];

const formatTimeStamp = (date = new Date()) =>
  date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const getLocalClientDateTime = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return {
    clientDate: `${year}-${month}-${day}`,
    clientTime: `${hours}:${minutes}`
  };
};

const getDoctorInitials = (doc) => {
  const first = (doc?.firstname || doc?.name?.replace(/^dr\.?\s+/i, '') || 'D').charAt(0);
  const last = (doc?.lastname || '').charAt(0);
  return `${first}${last}`.toUpperCase() || 'DR';
};

const getSafeImageSrc = (imagePath) => {
  if (!imagePath || typeof imagePath !== 'string') return '';
  if (imagePath.startsWith('//')) return '';
  if (imagePath.startsWith('/')) return imagePath;
  if (/^https?:\/\//i.test(imagePath)) return imagePath;
  return `/${imagePath}`;
};

const isSafeJitsiUrl = (url) =>
  typeof url === 'string' && /^https:\/\/meet\.jit\.si\/[A-Za-z0-9_-]+$/.test(url);

const buildWelcomeMessage = (meta, hasToken) => {
  const greetingName = meta?.userName ? ` ${meta.userName.split(' ')[0]}` : '';
  const doctorLine = meta?.doctorCount > 0
    ? ` I can help you explore our **${meta.doctorCount}** available doctor${meta.doctorCount === 1 ? '' : 's'}`
    : ' I can help you explore doctors, fees, and timings';
  const apptLine = hasToken
    ? ', check your **appointments**, billing totals, and video calls, or share promo codes.'
    : ', check specializations and promo codes, or help you sign in to view your appointments.';

  return {
    id: `welcome-${Date.now()}`,
    role: 'assistant',
    content: `Hi${greetingName}! I'm your **HealthCare AI Assistant**.${doctorLine}${apptLine}`,
    timestamp: formatTimeStamp(),
    doctors: [],
    appointments: [],
    actions: [],
    suggestions:
      meta?.suggestions?.length > 0
        ? meta.suggestions
        : hasToken
          ? DEFAULT_USER_SUGGESTIONS
          : DEFAULT_GUEST_SUGGESTIONS
  };
};

const renderInlineFormatting = (line, keyPrefix) => {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g);
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return <strong key={key}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code key={key} className="hc-assistant-code">
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
      return <em key={key}>{token.slice(1, -1)}</em>;
    }
    return <React.Fragment key={key}>{token}</React.Fragment>;
  });
};

const renderFormattedText = (text) => {
  const lines = String(text || '').split('\n');
  return lines.map((line, idx) => {
    if (!line.trim()) {
      return <div key={`sp-${idx}`} className="hc-assistant-line-spacer" />;
    }
    return (
      <p key={`ln-${idx}`} className="hc-assistant-line">
        {renderInlineFormatting(line, `ln-${idx}`)}
      </p>
    );
  });
};

const DoctorMiniCard = ({ doc }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const src = getSafeImageSrc(doc.image);

  return (
    <div className="hc-assistant-card">
      <div className="hc-assistant-card-top">
        {src && !imgFailed ? (
          <img
            src={src}
            alt={doc.name}
            className="hc-assistant-doc-img"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="hc-assistant-doc-initials" aria-hidden="true">
            {getDoctorInitials(doc)}
          </div>
        )}
        <div className="hc-assistant-card-heading">
          <p className="hc-assistant-card-title">{doc.name}</p>
          <span className="hc-assistant-badge">{doc.specialization}</span>
        </div>
      </div>
      <div className="hc-assistant-card-meta">
        <span><strong>Exp:</strong> {doc.experience} yrs</span>
        <span><strong>Fee:</strong> ₹{doc.fees}</span>
        <span><strong>Time:</strong> {doc.timeFrom}–{doc.timeTo}</span>
        {doc.contact && <span><strong>Ph:</strong> {doc.contact}</span>}
      </div>
      {doc.add_details && <p className="hc-assistant-card-note">{doc.add_details}</p>}
    </div>
  );
};

const AppointmentMiniCard = ({ appt }) => {
  const statusLabel =
    appt.status === 'joinable'
      ? 'Joinable Now'
      : appt.status === 'past'
        ? 'Past'
        : 'Upcoming';

  return (
    <div className="hc-assistant-card">
      <div className="hc-assistant-appt-header">
        <div>
          <p className="hc-assistant-card-title">{appt.doctorName}</p>
          <span className="hc-assistant-badge">{appt.specialization}</span>
        </div>
        <span className={`hc-assistant-badge hc-assistant-badge--${appt.status || 'upcoming'}`}>
          {statusLabel}
        </span>
      </div>
      <div className="hc-assistant-card-meta">
        <span><strong>Date:</strong> {appt.date}</span>
        <span><strong>Time:</strong> {appt.time}</span>
        <span><strong>Paid:</strong> ₹{appt.totalAmount}</span>
        {appt.paymentMode && <span><strong>Mode:</strong> {appt.paymentMode}</span>}
      </div>
      {appt.patientName && (
        <p className="hc-assistant-card-note">
          <strong>Patient:</strong> {appt.patientName}
          {appt.symptoms ? ` • Symptoms: ${appt.symptoms}` : ''}
        </p>
      )}
      {appt.status === 'joinable' && isSafeJitsiUrl(appt.joinUrl) && (
        <a
          href={appt.joinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="hc-assistant-join-link"
        >
          Join Video Call
        </a>
      )}
    </div>
  );
};

const AiAssistant = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [token, setToken] = useState(() => localStorage.getItem('token') || '');
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [meta, setMeta] = useState(null);
  const [messages, setMessages] = useState(() => [
    buildWelcomeMessage(null, Boolean(localStorage.getItem('token')))
  ]);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const prevTokenRef = useRef(token);

  // Sync auth token on navigation (same-tab login/logout) and cross-tab storage changes
  useEffect(() => {
    const currentToken = localStorage.getItem('token') || '';
    if (currentToken !== token) {
      setToken(currentToken);
    }
  }, [location.pathname, token]);

  useEffect(() => {
    const handleStorage = () => {
      setToken(localStorage.getItem('token') || '');
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Reset conversation when user logs in, logs out, or switches account
  useEffect(() => {
    if (prevTokenRef.current !== token) {
      prevTokenRef.current = token;
      setMeta(null);
      setMessages([buildWelcomeMessage(null, Boolean(token))]);
    }
  }, [token]);

  // Fetch assistant metadata (user greeting, doctor count, suggestions) when opened
  const fetchMeta = useCallback(async () => {
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await axios.get('/api/v1/assistant/info', { headers });
      if (res?.data?.success) {
        setMeta(res.data);
        setMessages((prev) => {
          if (prev.length === 1 && String(prev[0].id).startsWith('welcome-')) {
            return [buildWelcomeMessage(res.data, Boolean(token && res.data.authenticated))];
          }
          return prev;
        });
      }
    } catch (_err) {
      // Non-fatal: widget still works with default greeting
    }
  }, [token]);

  useEffect(() => {
    if (isOpen) {
      fetchMeta();
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }
  }, [isOpen, fetchMeta]);

  // Scroll to bottom on new messages or loading state
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSending, isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const sendMessage = async (textToSend) => {
    const trimmed = String(textToSend ?? input).trim();
    if (!trimmed || isSending) return;

    const activeToken = localStorage.getItem('token') || '';
    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: formatTimeStamp()
    };

    const historyPayload = messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.isError)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsSending(true);

    try {
      const { clientDate, clientTime } = getLocalClientDateTime();
      const headers = activeToken ? { Authorization: `Bearer ${activeToken}` } : {};
      const res = await axios.post(
        '/api/v1/assistant/chat',
        {
          message: trimmed,
          history: historyPayload,
          clientDate,
          clientTime
        },
        { headers }
      );

      const data = res?.data || {};
      const assistantMsg = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'I could not find an answer right now. Please try again.',
        timestamp: formatTimeStamp(),
        doctors: Array.isArray(data.doctors) ? data.doctors : [],
        appointments: Array.isArray(data.appointments) ? data.appointments : [],
        actions: Array.isArray(data.actions) ? data.actions : [],
        suggestions: Array.isArray(data.suggestions) ? data.suggestions : []
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (error) {
      const serverMsg = error?.response?.data?.message;
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          isError: true,
          content:
            serverMsg ||
            "Sorry, I couldn't connect to the assistant right now. Please make sure the server is running and try again.",
          timestamp: formatTimeStamp(),
          doctors: [],
          appointments: [],
          actions: [],
          suggestions: ['Available doctors', 'Show my appointments', 'How to book?']
        }
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage();
  };

  const handleClear = () => {
    setMessages([buildWelcomeMessage(meta, Boolean(token))]);
  };

  const handleActionClick = (path) => {
    if (!path) return;
    navigate(path);
    if (window.innerWidth <= 480) {
      setIsOpen(false);
    }
  };

  const lastMessageId = messages[messages.length - 1]?.id;

  return (
    <div className="hc-assistant-root">
      {isOpen && (
        <section
          className="hc-assistant-panel"
          role="dialog"
          aria-label="HealthCare AI Assistant"
        >
          <header className="hc-assistant-header">
            <div className="hc-assistant-header-info">
              <div className="hc-assistant-avatar" aria-hidden="true">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 2a4 4 0 0 1 4 4v2h2a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-2l-4 4-4-4H6a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3h2V6a4 4 0 0 1 4-4z" />
                  <circle cx="9.5" cy="13" r="1" fill="currentColor" stroke="none" />
                  <circle cx="14.5" cy="13" r="1" fill="currentColor" stroke="none" />
                </svg>
              </div>
              <div>
                <h3 className="hc-assistant-title">HealthCare Assistant</h3>
                <p className="hc-assistant-subtitle">
                  <span className="hc-assistant-inline-dot" aria-hidden="true" />
                  {meta?.llmEnabled ? 'AI-powered • Live data' : 'Appointments, doctors & help'}
                </p>
              </div>
            </div>

            <div className="hc-assistant-header-actions">
              <button
                type="button"
                className="hc-assistant-icon-btn"
                onClick={handleClear}
                title="Reset conversation"
                aria-label="Reset conversation"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
              </button>
              <button
                type="button"
                className="hc-assistant-icon-btn"
                onClick={() => setIsOpen(false)}
                title="Close assistant"
                aria-label="Close assistant"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </header>

          <div className="hc-assistant-messages" aria-live="polite">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`hc-assistant-msg hc-assistant-msg--${msg.role}${
                  msg.isError ? ' hc-assistant-msg--error' : ''
                }`}
              >
                <div className="hc-assistant-bubble">
                  {msg.role === 'assistant'
                    ? renderFormattedText(msg.content)
                    : <p className="hc-assistant-line">{msg.content}</p>}
                </div>

                {Array.isArray(msg.doctors) && msg.doctors.length > 0 && (
                  <div className="hc-assistant-cards">
                    {msg.doctors.map((doc) => (
                      <DoctorMiniCard key={doc._id || doc.email || doc.name} doc={doc} />
                    ))}
                  </div>
                )}

                {Array.isArray(msg.appointments) && msg.appointments.length > 0 && (
                  <div className="hc-assistant-cards">
                    {msg.appointments.map((appt) => (
                      <AppointmentMiniCard key={appt._id} appt={appt} />
                    ))}
                  </div>
                )}

                {Array.isArray(msg.actions) && msg.actions.length > 0 && (
                  <div className="hc-assistant-actions">
                    {msg.actions.map((act) => (
                      <button
                        key={`${msg.id}-${act.path}-${act.label}`}
                        type="button"
                        className="hc-assistant-action-btn"
                        onClick={() => handleActionClick(act.path)}
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                )}

                {msg.id === lastMessageId &&
                  Array.isArray(msg.suggestions) &&
                  msg.suggestions.length > 0 && (
                    <div className="hc-assistant-suggestions">
                      {msg.suggestions.map((suggestion) => (
                        <button
                          key={`${msg.id}-${suggestion}`}
                          type="button"
                          className="hc-assistant-chip"
                          disabled={isSending}
                          onClick={() => sendMessage(suggestion)}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  )}

                <span className="hc-assistant-time">{msg.timestamp}</span>
              </div>
            ))}

            {isSending && (
              <div className="hc-assistant-msg hc-assistant-msg--assistant">
                <div className="hc-assistant-bubble hc-assistant-typing" aria-label="Assistant is typing">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form className="hc-assistant-footer" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              type="text"
              className="hc-assistant-input"
              placeholder="Ask about appointments, doctors..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
              disabled={isSending}
              aria-label="Message to HealthCare AI Assistant"
            />
            <button
              type="submit"
              className="hc-assistant-send-btn"
              disabled={!input.trim() || isSending}
              aria-label="Send message"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        </section>
      )}

      <div className="hc-assistant-fab-wrap">
        {!isOpen && <span className="hc-assistant-fab-label">AI Assistant</span>}
        <button
          type="button"
          className="hc-assistant-fab"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label={isOpen ? 'Close AI Assistant' : 'Open AI Assistant'}
          aria-expanded={isOpen}
        >
          {!isOpen && <span className="hc-assistant-status-dot" aria-hidden="true" />}
          {isOpen ? (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          ) : (
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M12 7l.9 2.1L15 10l-2.1.9L12 13l-.9-2.1L9 10l2.1-.9L12 7z" fill="currentColor" stroke="none" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
};

export default AiAssistant;
