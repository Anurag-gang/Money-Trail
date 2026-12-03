import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Create a MONEY TRAIL workspace account for the synthetic demo.",
};

export default function RegisterPage() {
  return <RegisterForm />;
}
