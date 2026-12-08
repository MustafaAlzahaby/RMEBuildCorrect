import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";

import "./styles.css";
import { AdminPage } from "@/routes/admin";
import { ConcreteFootingReferencesPage } from "@/routes/concrete-footing-references";
import { ConcreteFootingWorkspace } from "@/routes/concrete-footing-workspace";
import { DashboardPage } from "@/routes/dashboard";
import { HomePage } from "@/routes";
import { LessonPage } from "@/routes/lessons.$id";
import { LibraryPage } from "@/routes/library";
import { LoginPage } from "@/routes/login";
import { RegisterPage } from "@/routes/register";
import { SubmissionsPage } from "@/routes/submissions";
import { SubdivisionGuidePage } from "@/routes/subdivision-guide";
import { VerifyEmailPage } from "@/routes/verify-email";
import { AuthProvider } from "@/context/AuthContext";
import { SubmissionActivityProvider } from "@/context/SubmissionActivityProvider";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { GuestOnlyRoute, ProtectedRoute } from "@/components/ProtectedRoute";
import { Toaster } from "@/components/ui/sonner";
import { submissionFeedbackToasterId } from "@/components/ui/submission-feedback";
import { reportLovableError } from "@/lib/lovable-error-reporting";

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    reportLovableError(error, { boundary: "react_router_root_error_boundary" });
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background px-4">
          <div className="max-w-md text-center">
            <h1 className="font-display text-xl font-semibold uppercase tracking-wide text-foreground">
              This page didn't load
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Something went wrong on our end. You can try refreshing or head back home.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button
                onClick={() => this.setState({ error: null })}
                className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Try again
              </button>
              <a
                href="/"
                className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
              >
                Go home
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function NotFoundPage() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-primary">404</h1>
        <h2 className="mt-4 font-display text-xl font-semibold uppercase tracking-wide text-foreground">
          Page not found
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SubmissionActivityProvider>
          <div className="flex min-h-screen flex-col">
            <Navbar />
            <main className="flex-1">
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route
                  path="/library/concrete-footings/references"
                  element={
                    <ProtectedRoute>
                      <ConcreteFootingReferencesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/library"
                  element={
                    <ProtectedRoute>
                      <LibraryPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/library/concrete-footings"
                  element={
                    <ProtectedRoute>
                      <ConcreteFootingWorkspace />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/library/subdivisions/:categoryId"
                  element={
                    <ProtectedRoute>
                      <SubdivisionGuidePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/lessons/:id"
                  element={
                    <ProtectedRoute>
                      <LessonPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute requireAdmin>
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/submissions"
                  element={
                    <ProtectedRoute>
                      <SubmissionsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/login"
                  element={
                    <GuestOnlyRoute>
                      <LoginPage />
                    </GuestOnlyRoute>
                  }
                />
                <Route
                  path="/register"
                  element={
                    <GuestOnlyRoute>
                      <RegisterPage />
                    </GuestOnlyRoute>
                  }
                />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </main>
            <Footer />
          </div>
          <Toaster />
          <Toaster
            id={submissionFeedbackToasterId}
            position="top-center"
            containerAriaLabel="Submission confirmations"
            className="submission-feedback-toaster"
            visibleToasts={1}
            offset={{ top: "50dvh" }}
            mobileOffset={{ top: "50dvh" }}
            style={{
              width: "min(22rem, calc(100vw - 2rem))",
              left: "50%",
              right: "auto",
              transform: "translateX(-50%)",
            }}
          />
        </SubmissionActivityProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
