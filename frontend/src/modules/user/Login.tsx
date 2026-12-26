import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { sendOTP, verifyOTP, VerifyOTPResponse } from '../../services/api/auth/customerAuthService';

type CustomerUser = VerifyOTPResponse['data']['user'];
type ApiError = { response?: { data?: { message?: string } } };
import { updateProfile } from '../../services/api/customerService';
import { useAuth } from '../../context/AuthContext';
import { registerFCMToken } from '../../services/pushNotificationService';
import OTPInput from '../../components/OTPInput';
import PolicyModal from '../../components/PolicyModal';
import Lottie from 'lottie-react';
import groceryAnimation from '../../../assets/animation/Grocery-animation.json';
import logoImg from '@assets/vrumarket-logo/vrumarket-user-logo.png';

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [mobileNumber, setMobileNumber] = useState('');
  const [showOTP, setShowOTP] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(() => sessionStorage.getItem('loginNotice') || '');
  const [showPolicy, setShowPolicy] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  // New users: after OTP verification we ask for their name (email optional)
  // before signing them in.
  const [pendingAuth, setPendingAuth] = useState<{ token: string; user: CustomerUser } | null>(null);
  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [policyType, setPolicyType] = useState<{ type: 'customer' | 'delivery' | 'seller', title?: string }>({ type: 'customer' });
  // On phones the on-screen keyboard covers the lower half of the screen. When
  // a field takes focus we shrink the artwork and scroll the field into view so
  // it never ends up behind the keyboard.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const inputSectionRef = useRef<HTMLDivElement>(null);

  const handleFieldFocus = () => {
    setKeyboardOpen(true);
    // Wait for the keyboard animation and the layout shrink before scrolling.
    setTimeout(() => {
      inputSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 350);
  };

  useEffect(() => {
    sessionStorage.removeItem('loginNotice');
  }, []);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  const handleContinue = async () => {
    if (mobileNumber.length !== 10) return;

    setLoading(true);
    setError('');

    try {
      const response = await sendOTP(mobileNumber);
      if (response.sessionId) {
        setSessionId(response.sessionId);
      }
      setShowOTP(true);
      setResendTimer(30); // Start the 30-second timer
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to initiate call. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleOTPComplete = async (otp: string) => {
    setLoading(true);
    setError('');

    try {
      const response = await verifyOTP(mobileNumber, otp, sessionId);
      if (response.success && response.data) {
        const { token, user, isNewUser, needsProfile } = response.data;
        if (isNewUser || needsProfile) {
          setPendingAuth({ token, user });
          setProfileName('');
          setProfileEmail(user.email || '');
          return;
        }
        completeLogin(token, user);
      }
    } catch (err) {
      setError((err as ApiError).response?.data?.message || 'Invalid OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const completeLogin = (token: string, user: CustomerUser) => {
    login(token, {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email || '',
      walletAmount: user.walletAmount,
      refCode: user.refCode,
      status: user.status,
      userType: 'Customer',
    });

    // Ensure FCM token is immediately registered/synced for this customer
    registerFCMToken(true).catch((fcmErr) => {
      console.warn('FCM token registration error on login:', fcmErr);
    });

    navigate('/');
  };

  const handleProfileSubmit = async () => {
    if (!pendingAuth) return;
    const name = profileName.trim();
    const email = profileEmail.trim();

    if (name.length < 2) {
      setError('Please enter your name');
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid email address or leave it empty');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const response = await updateProfile({ name, email }, pendingAuth.token);
      if (response.success) {
        completeLogin(pendingAuth.token, {
          ...pendingAuth.user,
          name: response.data.name,
          email: response.data.email || '',
        });
      }
    } catch (err) {
      setError((err as ApiError).response?.data?.message || 'Could not save your details. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100svh] bg-gradient-to-br from-green-50 to-green-100 flex flex-col relative overflow-x-hidden overflow-y-auto">

      {/* Background Decorative Elements */}
      <div className="absolute top-[-10%] left-[-10%] w-64 h-64 bg-green-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob pointer-events-none"></div>
      <div className="absolute top-[-10%] right-[-10%] w-64 h-64 bg-orange-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-2000 pointer-events-none"></div>
      <div className="absolute bottom-[-10%] left-[20%] w-64 h-64 bg-yellow-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-4000 pointer-events-none"></div>

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col items-center justify-center w-full p-4 pt-[calc(1rem+var(--status-bar-inset))] sm:min-h-[500px] relative z-10">
        {/* Main Card */}
        <div className="w-full max-w-md bg-white/90 backdrop-blur-xl rounded-[28px] shadow-[0_24px_60px_-20px_rgba(76,29,149,0.25)] overflow-hidden border border-white/60 relative transition-all duration-300">

        {/* Animation Section */}
        <div className="w-full bg-gradient-to-b from-white/50 to-transparent p-6 pb-0 flex flex-col items-center">
          {/* Logo */}
          <div className="mb-1">
            <img
              src={logoImg}
              alt="VruMarket"
              draggable={false}
              className={`w-auto object-contain select-none pointer-events-none transition-all duration-300 sm:h-32 ${
                keyboardOpen ? 'h-16' : 'h-28'
              }`}
            />
          </div>

          {/* Lottie Animation */}
          <div
            className={`-mt-2 overflow-hidden transition-all duration-300 sm:w-60 sm:h-60 sm:opacity-100 ${
              keyboardOpen ? 'w-0 h-0 opacity-0' : 'w-52 h-52 opacity-100'
            }`}>
            <Lottie animationData={groceryAnimation} loop={true} />
          </div>

          {/* The negative margin closes the gap under the animation's padding.
              With the animation collapsed it would ride up onto the logo, so
              it only applies while the artwork is showing. */}
          <h2
            className={`text-[26px] sm:text-3xl font-black tracking-tight text-neutral-800 text-center mb-2 sm:mt-[-16px] ${
              keyboardOpen ? 'mt-3' : 'mt-[-16px]'
            }`}>
            {pendingAuth ? 'Almost there!' : showOTP ? 'Verification' : 'Welcome Back!'}
          </h2>
          <p
            className={`text-neutral-500 text-center text-sm px-6 leading-relaxed transition-all duration-300 ${
              keyboardOpen ? 'mb-4' : 'mb-6'
            }`}>
            {pendingAuth
              ? 'Tell us your name to finish setting up your account.'
              : showOTP
              ? `Enter the code sent to +91 ${mobileNumber}`
              : 'Groceries delivered in 24 minutes. Login to continue.'}
          </p>
        </div>

        {/* Input Section */}
        <div
          ref={inputSectionRef}
          className="px-8 pb-8 scroll-mt-4"
          onFocusCapture={handleFieldFocus}
          onBlurCapture={() => setKeyboardOpen(false)}>
          {pendingAuth ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5 ml-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value.slice(0, 50))}
                  className="block w-full px-4 py-3.5 bg-neutral-50 border border-neutral-200 rounded-2xl text-base font-semibold text-neutral-900 placeholder:font-normal placeholder-neutral-400 focus:outline-none focus:ring-4 focus:ring-[#ba9af7]/25 focus:border-[#ba9af7] focus:bg-white transition-all"
                  placeholder="Enter your full name"
                  autoComplete="name"
                  disabled={loading}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5 ml-1">
                  Email <span className="text-neutral-400 font-normal">(optional)</span>
                </label>
                <input
                  type="email"
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  className="block w-full px-4 py-3.5 bg-neutral-50 border border-neutral-200 rounded-2xl text-base font-semibold text-neutral-900 placeholder:font-normal placeholder-neutral-400 focus:outline-none focus:ring-4 focus:ring-[#ba9af7]/25 focus:border-[#ba9af7] focus:bg-white transition-all"
                  placeholder="Enter your email"
                  autoComplete="email"
                  disabled={loading}
                />
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-100 rounded-xl text-sm text-red-600 animate-fadeIn">
                  {error}
                </div>
              )}

              <button
                onClick={handleProfileSubmit}
                disabled={profileName.trim().length < 2 || loading}
                className={`w-full py-3.5 px-6 rounded-2xl font-bold text-lg transition-all duration-200 ${profileName.trim().length >= 2 && !loading
                  ? 'bg-[#ba9af7] text-white shadow-lg shadow-[#ba9af7]/40 hover:bg-[#a985f3]'
                  : 'bg-neutral-100 text-neutral-400 cursor-not-allowed'
                  }`}
              >
                {loading ? 'Saving...' : 'Continue'}
              </button>
            </div>
          ) : !showOTP ? (
            <div className="space-y-4">
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-4 pr-3 flex items-center pointer-events-none">
                  <span className="text-neutral-600 font-semibold text-lg">+91</span>
                  <span className="ml-3 h-6 w-px bg-neutral-200" />
                </div>
                <input
                  type="tel"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="block w-full pl-[72px] pr-4 py-4 bg-neutral-50 border border-neutral-200 rounded-2xl text-lg font-semibold tracking-wide text-neutral-900 placeholder:font-normal placeholder-neutral-400 focus:outline-none focus:ring-4 focus:ring-[#ba9af7]/25 focus:border-[#ba9af7] focus:bg-white transition-all"
                  placeholder="Enter mobile number"
                  maxLength={10}
                  disabled={loading}
                />
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-sm text-red-600 animate-fadeIn">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
                    <path d="M12 8V12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <circle cx="12" cy="16" r="1" fill="currentColor" />
                  </svg>
                  {error}
                </div>
              )}

              <button
                onClick={handleContinue}
                disabled={mobileNumber.length !== 10 || loading}
                className={`w-full py-3.5 px-6 rounded-2xl font-bold text-lg transition-all duration-200 ${mobileNumber.length === 10 && !loading
                  ? 'bg-[#ba9af7] text-white shadow-lg shadow-[#ba9af7]/40 hover:bg-[#a985f3] hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0'
                  : 'bg-neutral-100 text-neutral-400 cursor-not-allowed'
                  }`}
              >
                {loading ? (
                  <div className="flex items-center justify-center gap-2">
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Processing...</span>
                  </div>
                ) : (
                  'Continue'
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex justify-center">
                <OTPInput
                  onComplete={handleOTPComplete}
                  disabled={loading}
                  focusBorderClass="focus:border-[#ba9af7]"
                  focusRingClass="focus:ring-[#ba9af7]/20"
                  hoverBorderClass="hover:border-[#ba9af7]/60"
                />
              </div>

              {error && (
                <div className="text-center text-sm text-red-600 bg-red-50 py-2 px-4 rounded-lg">
                  {error}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => {
                    setShowOTP(false);
                    setError('');
                  }}
                  disabled={loading}
                  className="flex-1 py-3 px-4 rounded-xl font-semibold text-sm bg-neutral-100 text-neutral-600 hover:bg-neutral-200 hover:text-neutral-800 transition-colors"
                >
                  Change Number
                </button>
                <button
                  onClick={handleContinue}
                  disabled={loading || resendTimer > 0}
                  className={`flex-1 py-3 px-4 rounded-xl font-semibold text-sm transition-colors ${
                    resendTimer > 0 
                      ? 'bg-neutral-100 text-neutral-400 cursor-not-allowed border border-transparent' 
                      : 'bg-purple-50 text-[#ba9af7] border border-[#ba9af7]/30 hover:bg-purple-100'
                  }`}
                >
                  {loading ? 'Sending...' : resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                </button>
              </div>
            </div>
          )}


            <p className="mt-8 text-center text-[11px] text-neutral-400 px-6 leading-normal">
              By continuing, you agree to our{' '}
              <button 
                onClick={() => {
                  setPolicyType({ type: 'customer', title: 'Terms' });
                  setShowPolicy(true);
                }}
                className="text-[#ba9af7] font-semibold hover:underline"
              >
                Terms of Service
              </button>{' '}
              &{' '}
              <button 
                onClick={() => {
                  setPolicyType({ type: 'customer', title: 'Privacy' });
                  setShowPolicy(true);
                }}
                className="text-[#ba9af7] font-semibold hover:underline"
              >
                Privacy Policy
              </button>
            </p>
        </div>
      </div>
      </div>

      <PolicyModal 
        isOpen={showPolicy}
        onClose={() => setShowPolicy(false)}
        type={policyType.type}
        titleSearch={policyType.title}
      />

      {/* Footer Branding */}
      <div className="w-full text-center pb-6 pt-4 shrink-0 relative z-10">
        <p className="text-xs font-medium text-neutral-500 opacity-60 uppercase tracking-widest">
          Powered by Vrushahi
        </p>
      </div>

      <style>{`
        @keyframes blob {
          0% { transform: translate(0px, 0px) scale(1); }
          33% { transform: translate(30px, -50px) scale(1.1); }
          66% { transform: translate(-20px, 20px) scale(0.9); }
          100% { transform: translate(0px, 0px) scale(1); }
        }
        .animate-blob {
          animation: blob 7s infinite;
        }
        .animation-delay-2000 {
          animation-delay: 2s;
        }
        .animation-delay-4000 {
          animation-delay: 4s;
        }
        .animate-fadeIn {
          animation: fadeIn 0.3s ease-out;
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}


