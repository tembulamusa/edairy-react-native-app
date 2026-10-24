import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useConnectivity } from '../context/ConnectivityContext';

const ConnectivityToast: React.FC = () => {
  const { isConnected, isInternetReachable, connectionType } = useConnectivity();
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'offline' | 'online'>('offline');
  const [fadeAnim] = useState(new Animated.Value(0));
  const [slideAnim] = useState(new Animated.Value(-100));
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    const isOnline = isConnected && isInternetReachable;

    if (!isOnline) {
      wasOfflineRef.current = true;
      setToastMessage('You are offline - you can keep working');
      setToastType('offline');
      setShowToast(true);
      return;
    }

    if (!wasOfflineRef.current) {
      return;
    }

    wasOfflineRef.current = false;
    setToastMessage(`You're back online! (${connectionType})`);
    setToastType('online');
    setShowToast(true);

    const timer = setTimeout(() => {
      setShowToast(false);
    }, 3000);

    return () => clearTimeout(timer);
  }, [isConnected, isInternetReachable, connectionType]);

  useEffect(() => {
    if (showToast) {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: -100,
          duration: 300,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [showToast, fadeAnim, slideAnim]);

  if (!showToast) {
    return null;
  }

  const backgroundColor = toastType === 'online' ? '#16a34a' : '#dc2626';

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          opacity: fadeAnim,
          transform: [{ translateY: slideAnim }],
          backgroundColor,
        },
      ]}
    >
      <View style={styles.bannerContent}>
        <Icon
          name={toastType === 'online' ? 'wifi' : 'wifi-off'}
          size={20}
          color="#ffffff"
          style={styles.icon}
        />
        <Text style={styles.bannerText}>{toastMessage}</Text>
        {toastType === 'online' && (
          <TouchableOpacity
            style={styles.dismissButton}
            onPress={() => setShowToast(false)}
          >
            <Icon name="close" size={16} color="#ffffff" />
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  bannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  icon: {
    marginRight: 8,
  },
  bannerText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  dismissButton: {
    padding: 4,
    marginLeft: 8,
  },
});

export default ConnectivityToast;
