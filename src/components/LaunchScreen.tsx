import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  Animated,
  Easing,
  StatusBar,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { formatAppInstanceSlug, formatInstanceApiHostPreview } from '../utils/appInstanceConfig';
import FriesianCowZoom from './FriesianCowZoom';
import { colors } from '../theme/designTokens';

interface LaunchScreenProps {
  visible: boolean;
  setupRequired?: boolean;
  saving?: boolean;
  onSetupComplete?: (appName: string) => void | Promise<void>;
}

const DOTS = ['', '.', '..', '...'];

function DairySplashAnimation() {
  const logoScale = useRef(new Animated.Value(0.92)).current;
  const [dotIndex, setDotIndex] = useState(0);

  useEffect(() => {
    Animated.spring(logoScale, {
      toValue: 1,
      friction: 6,
      tension: 40,
      useNativeDriver: true,
    }).start();

    const logoPulse = Animated.loop(
      Animated.sequence([
        Animated.timing(logoScale, {
          toValue: 1.04,
          duration: 1200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(logoScale, {
          toValue: 1,
          duration: 1200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    logoPulse.start();

    const dotTimer = setInterval(() => {
      setDotIndex((prev) => (prev + 1) % DOTS.length);
    }, 450);

    return () => {
      logoPulse.stop();
      clearInterval(dotTimer);
    };
  }, [logoScale]);

  return (
    <View style={splashStyles.wrapper}>
      <Animated.View style={{ transform: [{ scale: logoScale }] }}>
        <Image
          source={require('../assets/images/edairy-logo.png')}
          style={splashStyles.logo}
          resizeMode="contain"
        />
      </Animated.View>

      <Text style={splashStyles.brand}>eDairy</Text>
      <Text style={splashStyles.tagline}>Dairy management, simplified</Text>

      <FriesianCowZoom />

      <Text style={splashStyles.loadingText}>Loading{DOTS[dotIndex]}</Text>
    </View>
  );
}

const LaunchScreen: React.FC<LaunchScreenProps> = ({
  visible,
  setupRequired = false,
  saving = false,
  onSetupComplete,
}) => {
  const [rendered, setRendered] = useState(visible);
  const overlayOpacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [formSlide] = useState(new Animated.Value(0));
  const [appName, setAppName] = useState('');
  const [error, setError] = useState('');

  const previewSlug = formatAppInstanceSlug(appName);
  const previewHost = formatInstanceApiHostPreview(previewSlug);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      overlayOpacity.stopAnimation();
      Animated.timing(overlayOpacity, {
        toValue: 1,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }

    overlayOpacity.stopAnimation();
    Animated.timing(overlayOpacity, {
      toValue: 0,
      duration: 800,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setRendered(false);
      }
    });
  }, [visible, overlayOpacity]);

  useEffect(() => {
    if (!visible || !setupRequired) {
      return;
    }

    formSlide.setValue(24);
    Animated.timing(formSlide, {
      toValue: 0,
      duration: 500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, setupRequired, formSlide]);

  if (!rendered) {
    return null;
  }

  const handleContinue = async () => {
    const trimmed = appName.trim();
    if (!trimmed) {
      setError('Please enter the app name.');
      return;
    }

    const slug = formatAppInstanceSlug(trimmed);
    if (!slug) {
      setError('Please enter a valid app name.');
      return;
    }

    try {
      setError('');
      await onSetupComplete?.(trimmed);
    } catch (err: any) {
      setError(err?.message || 'Failed to save configuration.');
    }
  };

  return (
    <>
      <StatusBar backgroundColor={colors.primary} barStyle="light-content" />
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[styles.fullScreenOverlay, { opacity: overlayOpacity }]}
      >
        <KeyboardAvoidingView
          style={styles.keyboardAvoid}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {setupRequired ? (
            <ScrollView
              contentContainerStyle={styles.setupScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Animated.View
                style={[
                  styles.setupCard,
                  { transform: [{ translateY: formSlide }] },
                ]}
              >
                <Image
                  source={require('../assets/images/edairy-logo.png')}
                  style={styles.setupLogo}
                  resizeMode="contain"
                />
                <Text style={styles.setupTitle}>Name your dairy</Text>
                <Text style={styles.setupSubtitle}>
                  This connects the app to your dairy&apos;s data.
                </Text>

                <TextInput
                  style={styles.input}
                  placeholder="e.g. Tigania West"
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  value={appName}
                  onChangeText={(value) => {
                    setAppName(value);
                    if (error) setError('');
                  }}
                  autoCapitalize="words"
                  editable={!saving}
                />

                {previewHost ? (
                  <Text style={styles.slugPreview}>{previewHost}</Text>
                ) : null}

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                <TouchableOpacity
                  style={[styles.continueButton, saving && styles.buttonDisabled]}
                  onPress={handleContinue}
                  disabled={saving}
                >
                  <Text style={styles.continueButtonText}>
                    {saving ? 'Saving...' : 'Continue'}
                  </Text>
                </TouchableOpacity>
              </Animated.View>
            </ScrollView>
          ) : (
            <View style={styles.splashBody}>
              <DairySplashAnimation />
            </View>
          )}
        </KeyboardAvoidingView>
      </Animated.View>
    </>
  );
};

const splashStyles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  logo: {
    width: 112,
    height: 112,
    marginBottom: 12,
  },
  brand: {
    color: colors.textOnPrimary,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 6,
  },
  tagline: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 15,
    fontWeight: '500',
    marginBottom: 16,
    textAlign: 'center',
  },
  loadingText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: 0.5,
    minWidth: 100,
    textAlign: 'center',
    marginTop: 4,
  },
});

const styles = StyleSheet.create({
  fullScreenOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.primary,
    zIndex: 9999,
  },
  keyboardAvoid: {
    flex: 1,
  },
  splashBody: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  setupScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  setupCard: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    padding: 28,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  setupLogo: {
    width: 80,
    height: 80,
    marginBottom: 20,
  },
  setupTitle: {
    color: colors.textOnPrimary,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  setupSubtitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: colors.textOnPrimary,
    fontSize: 17,
    backgroundColor: 'rgba(255,255,255,0.12)',
    marginBottom: 8,
  },
  slugPreview: {
    alignSelf: 'center',
    color: 'rgba(255,255,255,0.75)',
    fontSize: 13,
    marginBottom: 12,
    fontStyle: 'italic',
  },
  errorText: {
    alignSelf: 'center',
    color: '#FEE2E2',
    fontSize: 13,
    marginBottom: 12,
    textAlign: 'center',
  },
  continueButton: {
    width: '100%',
    backgroundColor: colors.textOnPrimary,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  continueButtonText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
});

export default LaunchScreen;
