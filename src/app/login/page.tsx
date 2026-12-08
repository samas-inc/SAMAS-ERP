import LoginForm from "@/features/auth/login-form";

export const metadata = {
  title: "Panele giriş | Samas ERP",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return <LoginForm />;
}
