import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { failed: boolean };

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unexpected React render error', error, info.componentStack);
  }

  render() {
    if (this.state.failed)
      return (
        <main className="container page" role="main">
          <section className="empty-state" role="alert">
            <div>
              <h1>Something went wrong.</h1>
              <p>Please refresh the page and try again.</p>
            </div>
            <div className="action-row">
              <button
                className="button"
                type="button"
                onClick={() => window.location.reload()}
              >
                Refresh page
              </button>
              <a className="button secondary" href="/">
                Return home
              </a>
            </div>
          </section>
        </main>
      );
    return this.props.children;
  }
}
