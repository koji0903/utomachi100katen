"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { User, onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";

export type UserRole = "admin" | "staff";

interface AuthContextType {
    user: User | null;
    role: UserRole;
    isAdmin: boolean;
    loading: boolean;
    isDemoMode: boolean;
    loginAsDemo: () => void;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    role: "staff",
    isAdmin: false,
    loading: true,
    isDemoMode: false,
    loginAsDemo: () => {},
    logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [role, setRole] = useState<UserRole>("staff");
    const [loading, setLoading] = useState(true);
    const [isDemoMode, setIsDemoMode] = useState(false);

    useEffect(() => {
        const isDemoEnabled = process.env.NEXT_PUBLIC_ENABLE_DEMO_MODE === "true";
        if (!isDemoEnabled && typeof window !== "undefined") {
            localStorage.removeItem("demo_mode");
        }
        const demoModeActive = isDemoEnabled && typeof window !== "undefined" && localStorage.getItem("demo_mode") === "true";

        if (demoModeActive) {
            setIsDemoMode(true);
            setRole("staff");
            setUser({
                uid: "demo-user",
                email: "demo@example.com",
                displayName: "デモユーザー",
                emailVerified: true,
                isAnonymous: false,
                metadata: {},
                providerData: [],
            } as unknown as User);
            setLoading(false);
        }

        const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
            if (typeof window !== "undefined" && !(isDemoEnabled && localStorage.getItem("demo_mode") === "true")) {
                setUser(currentUser);
                if (currentUser) {
                    try {
                        const tokenResult = await currentUser.getIdTokenResult();
                        setRole(tokenResult.claims?.role === "admin" ? "admin" : "staff");
                    } catch {
                        setRole("staff");
                    }
                } else {
                    setRole("staff");
                }
                setLoading(false);
            }
        });

        return () => unsubscribe();
    }, []);

    const loginAsDemo = () => {
        const isDemoEnabled = process.env.NEXT_PUBLIC_ENABLE_DEMO_MODE === "true";
        if (!isDemoEnabled) {
            if (process.env.NODE_ENV !== "production") {
                console.warn("[Auth] Demo mode is disabled");
            }
            return;
        }
        if (typeof window !== "undefined") {
            localStorage.setItem("demo_mode", "true");
        }
        setIsDemoMode(true);
        setRole("staff");
        setUser({
            uid: "demo-user",
            email: "demo@example.com",
            displayName: "デモユーザー",
            emailVerified: true,
            isAnonymous: false,
            metadata: {},
            providerData: [],
        } as any as User);
    };

    const logout = async () => {
        if (typeof window !== "undefined") {
            localStorage.removeItem("demo_mode");
        }
        setIsDemoMode(false);
        setRole("staff");
        setUser(null);
        await signOut(auth);
    };

    return (
        <AuthContext.Provider value={{ user, role, isAdmin: role === "admin", loading, isDemoMode, loginAsDemo, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
