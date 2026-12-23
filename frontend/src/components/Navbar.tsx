import { NotificationBell } from "./NotificationBell";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Menu, Moon, Sun, Shield, LayoutDashboard, LogOut, User as UserIcon } from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials } from "@/utils";
import { useSubmissionActivity } from "@/hooks/use-submission-activity";

export function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const { count } = useSubmissionActivity();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));

  function toggleTheme() {
    const dark = !isDark;
    document.documentElement.classList.toggle("dark", dark);
    setIsDark(dark);
    try {
      localStorage.setItem("rowad-theme", dark ? "dark" : "light");
    } catch {
      // The toggle still works for this visit.
    }
  }

  const navLinks = (
    <>
      {!isAuthenticated && (
        <NavLink
          to="/"
          end
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `text-sm font-medium transition-colors ${
              isActive ? "text-primary" : "text-foreground/80 hover:text-foreground"
            }`
          }
        >
          Home
        </NavLink>
      )}
      {isAuthenticated && (
        <NavLink
          to="/dashboard"
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `text-sm font-medium transition-colors ${
              isActive ? "text-primary" : "text-foreground/80 hover:text-foreground"
            }`
          }
        >
          Guides
        </NavLink>
      )}
      {user?.role === "contributor" && (
        <NavLink
          to="/submissions"
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `text-sm font-medium transition-colors ${isActive ? "text-primary" : "text-foreground/80 hover:text-foreground"}`
          }
        >
          <span className="relative inline-block">
            My submissions
            {count > 0 && (
              <span
                role="img"
                aria-label="New submission decisions"
                className="absolute -top-1.5 -end-1 size-2 rounded-full bg-red-500"
              />
            )}
          </span>
        </NavLink>
      )}
      {isAdmin && (
        <NavLink
          to="/admin"
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `text-sm font-medium transition-colors ${
              isActive ? "text-primary" : "text-foreground/80 hover:text-foreground"
            }`
          }
        >
          <span className="relative inline-block">
            Admin
            {count > 0 && (
              <span
                role="img"
                aria-label="Pending submissions"
                className="absolute -top-1.5 -end-1 size-2 rounded-full bg-red-500"
              />
            )}
          </span>
        </NavLink>
      )}
    </>
  );

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-sidebar/95 backdrop-blur supports-[backdrop-filter]:bg-sidebar/80">
      <div className="flex h-16 w-full items-center justify-between px-4 sm:px-6 lg:px-[clamp(1.5rem,2vw,3rem)]">
        <Link
          to={isAuthenticated ? "/dashboard" : "/"}
          className="flex shrink-0 flex-col items-start gap-1"
        >
          <img
            src="/rowad-logo.png"
            alt="Rowad Modern Engineering"
            className="h-9 w-auto rounded-sm dark:bg-white dark:px-1.5 dark:py-0.5"
          />
          <span className="sr-only">Field Guide</span>
          <span
            aria-hidden="true"
            className="flex w-full justify-between text-[10px] font-medium leading-none text-primary dark:px-1.5"
          >
            {Array.from("FIELD GUIDE", (letter, index) => (
              <span key={index}>{letter === " " ? "\u00a0" : letter}</span>
            ))}
          </span>
        </Link>

        <nav className="hidden items-center gap-6 md:flex">{navLinks}</nav>

        <div className="flex items-center gap-0 sm:gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0"
            onClick={toggleTheme}
            aria-label="Dark mode"
            aria-pressed={isDark}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </Button>
          {isAuthenticated && user && (
            <NotificationBell key={user.id} onNavigate={() => setOpen(false)} />
          )}
          {isAuthenticated && user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-full border border-border bg-surface px-2 py-1 hover:bg-accent transition-colors">
                  <Avatar className="h-7 w-7">
                    <AvatarFallback className="bg-primary text-primary-foreground text-xs font-bold">
                      {initials(user.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden text-sm font-medium pr-1 sm:inline">
                    {user.name.split(" ")[0]}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">{user.name}</span>
                    <span className="text-xs text-muted-foreground">{user.email}</span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate("/dashboard")}>
                  <LayoutDashboard className="mr-2 h-4 w-4" /> Guides
                </DropdownMenuItem>
                {isAdmin && (
                  <DropdownMenuItem onClick={() => navigate("/admin")}>
                    <Shield className="mr-2 h-4 w-4" /> Admin Panel
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    await logout();
                    navigate("/");
                  }}
                >
                  <LogOut className="mr-2 h-4 w-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button variant="ghost" size="sm" asChild className="min-h-11">
                <Link to="/login">
                  <UserIcon className="mr-1 h-4 w-4" />
                  Login
                </Link>
              </Button>
              <Button
                size="sm"
                asChild
                className="bg-primary-gradient text-primary-foreground hover:opacity-90"
              >
                <Link to="/register">Sign Up</Link>
              </Button>
            </>
          )}

          <Button
            variant="ghost"
            size="icon"
            className="order-first md:hidden"
            onClick={() => setOpen((o) => !o)}
            aria-label="Toggle menu"
            aria-expanded={open}
            aria-controls="mobile-navigation"
          >
            <Menu className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {open && (
        <div className="border-t border-border bg-sidebar md:hidden">
          <nav
            id="mobile-navigation"
            aria-label="Mobile navigation"
            className="flex flex-col gap-1 px-4 py-3 sm:px-6 [&>a]:flex [&>a]:min-h-11 [&>a]:items-center"
          >
            {navLinks}
          </nav>
        </div>
      )}
    </header>
  );
}
