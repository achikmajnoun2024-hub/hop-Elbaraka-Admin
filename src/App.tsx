import Admin from './Admin';
import { isSupabaseConfigured } from './lib/supabase';

export default function App() {
  if (!isSupabaseConfigured) {
    return <main className="admin-login" dir="rtl">
      <section className="admin-login-card">
        <span className="eyebrow">SHOP ELBARAKA · ADMIN</span>
        <h1>إعداد الاتصال غير مكتمل</h1>
        <p>تحقق من إعداد متغيرات Supabase الخاصة بلوحة الإدارة.</p>
      </section>
    </main>;
  }

  return <Admin />;
}
