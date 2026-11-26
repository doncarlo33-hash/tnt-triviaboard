import React from 'react';
import { STORAGE_KEY } from '../config.js';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo });
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  handleResetAndReload = () => {
    if (window.confirm("Clear saved local game state and reload the app?")) {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {}
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '32px',
          background: '#0a0d14',
          color: '#fff4dc',
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          overflowY: 'auto',
          display: 'grid',
          placeItems: 'center',
        }}>
          <div style={{
            maxWidth: '760px',
            width: '100%',
            background: '#131926',
            border: '1px solid rgba(255, 100, 100, 0.45)',
            borderRadius: '20px',
            padding: '28px',
            boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
          }}>
            <h1 style={{ margin: '0 0 12px', color: '#ff8a80' }}>Something went wrong</h1>
            <p style={{ margin: '0 0 18px', opacity: 0.8 }}>
              An unexpected error interrupted this screen. You can reload safely, or reset saved game state if the data was corrupted.
            </p>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}>
              <button
                type="button"
                className="primary-button"
                onClick={() => window.location.reload()}
              >
                Reload App
              </button>
              <button
                type="button"
                className="secondary-button danger-outline-button"
                onClick={this.handleResetAndReload}
              >
                Reset Saved State &amp; Reload
              </button>
            </div>
            <pre style={{
              background: 'rgba(0,0,0,0.45)',
              padding: '14px',
              borderRadius: '12px',
              overflowX: 'auto',
              fontSize: '0.82rem',
              color: '#ffcdd2',
            }}>
              {this.state.error && this.state.error.toString()}
              {this.state.errorInfo && this.state.errorInfo.componentStack}
            </pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
