import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Leaf, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AuroraBackground, SpotlightCard } from '@/components/ui/craft';
import { useAuth } from '@/context/AuthContext';
import BlurText from '@/components/BlurText';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const registerSchema = loginSchema
  .extend({
    fullName: z.string().min(2, 'Enter your full name'),
    confirmPassword: z.string().min(6, 'Confirm your password'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-dvh lg:grid-cols-2 bg-background">
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0d351d] via-[#14532d] to-[#166534] p-10 text-[#fafaf7]">
        <AuroraBackground />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.28) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 shadow-sm ring-1 ring-white/20 backdrop-blur-sm">
            <Leaf className="h-5 w-5 text-emerald-200" />
          </div>
          <div>
            <p className="font-display text-lg font-bold tracking-tight">IOTREX</p>
            <p className="text-xs text-emerald-200/90">Digital Farm Twin Platform</p>
          </div>
        </div>
        <div className="relative z-10 space-y-4">
          <BlurText
            // Shown word by word, so the page translator cannot find it.
            text={t('brand.motto')}
            className="font-display text-4xl font-bold leading-tight text-white"
            delay={80}
            animateBy="words"
          />
          <p className="max-w-md text-sm leading-relaxed text-emerald-100/85">
            Satellite field mapping, thermal &amp; vegetation intelligence, AI Crop Doctor diagnostics, and season operations in one calm platform.
          </p>
        </div>
        <div className="relative z-10 flex items-center gap-2 text-xs text-emerald-200/85">
          <ShieldCheck className="h-4 w-4 text-emerald-300" />
          <span>Your farm records, boundaries, and reports are private and securely protected.</span>
        </div>
      </div>

      <div className="bg-editorial-dots flex items-center justify-center p-6 sm:p-10">
        <SpotlightCard className="w-full max-w-md">
          <CardHeader>
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
              IOTREX Account
            </span>
            <CardTitle className="font-display text-2xl">{title}</CardTitle>
            <CardDescription>{subtitle}</CardDescription>
          </CardHeader>
          <CardContent>{children}</CardContent>
        </SpotlightCard>
      </div>
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }
    setError(null);
    setSubmitting(true);
    const res = await signIn(email, password);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    navigate('/dashboard');
  };

  return (
    <AuthLayout title="Sign in to IOTREX" subtitle="Access your Digital Farm Twin workspaces.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="login-email" className="text-xs font-medium text-foreground">
            Email address
          </label>
          <Input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="farmer@example.com"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="login-password" className="text-xs font-medium text-foreground">
            Password
          </label>
          <Input
            id="login-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 6 characters"
          />
        </div>
        {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? 'Signing in...' : 'Sign in with Supabase'}
        </Button>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            New to IOTREX?{' '}
            <Link to="/register" className="font-medium text-primary hover:underline">
              Create account
            </Link>
          </span>
          <Link to="/dashboard" className="font-medium text-muted-foreground hover:text-foreground underline">
            Offline workspace
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = registerSchema.safeParse({ fullName, email, password, confirmPassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check all fields');
      return;
    }
    setError(null);
    setInfo(null);
    setSubmitting(true);
    const res = await signUp(email, password, fullName);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (res.needsConfirmation) {
      setInfo('Account created! Please check your email inbox to confirm your address, then sign in.');
      return;
    }
    navigate('/onboarding');
  };

  return (
    <AuthLayout
      title="Create your IOTREX account"
      subtitle="Start with Step 1 of the 9-step Digital Farm onboarding flow."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1">
          <label htmlFor="reg-name" className="text-xs font-medium">
            Full Name
          </label>
          <Input
            id="reg-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full Name"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="reg-email" className="text-xs font-medium">
            Email Address
          </label>
          <Input
            id="reg-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="farmer@example.com"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="reg-pass" className="text-xs font-medium">
            Password
          </label>
          <Input
            id="reg-pass"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 6 characters"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="reg-confirm" className="text-xs font-medium">
            Confirm Password
          </label>
          <Input
            id="reg-confirm"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter password"
          />
        </div>
        {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
        {info ? <p className="text-xs font-medium text-emerald-700">{info}</p> : null}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? 'Creating account...' : 'Create Account & Start Onboarding'}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
