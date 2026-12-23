import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ORLIVA ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FBF9FE] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E7E1F6] rounded-3xl p-8 text-center shadow-[0_18px_44px_rgba(35,39,69,0.06)]">
            <h1 className="font-serif text-3xl text-[#1B1E32] mb-3">
              Something went wrong
            </h1>
            <p className="text-sm text-[#4B506B] mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/';
              }}
              className="px-6 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors"
            >
              Return to Storefront
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
