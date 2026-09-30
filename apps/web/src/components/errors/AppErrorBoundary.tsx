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
        <main className="page" role="main">
          <section className="empty-state" role="alert">
            <div>
              <h1>Something went wrong.</h1>
              <p>Please refresh the page and try again.</p>
            </div>
            <button
              className="button primary"
              type="button"
              onClick={() => window.location.reload()}
            >
              Refresh page
            </button>
          </section>
        </main>
      );
    return this.props.children;
  }
}
