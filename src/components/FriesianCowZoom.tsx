import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

const COW_IMAGE = require('../assets/images/friesian-cow.png');

/** Time to travel one zoom segment (each segment nudges the cow closer). */
const ZOOM_SEGMENT_MS = 55000;
const MIN_SCALE = 1.08;
const MAX_SCALE = 3.4;

export default function FriesianCowZoom() {
  const zoom = useRef(new Animated.Value(0)).current;
  const segmentRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    zoom.setValue(0);

    const runSegment = (from: number, to: number) => {
      zoom.setValue(from);

      segmentRef.current = Animated.timing(zoom, {
        toValue: to,
        duration: ZOOM_SEGMENT_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      });

      segmentRef.current.start(({ finished }) => {
        if (finished) {
          runSegment(to, to + 1);
        }
      });
    };

    runSegment(0, 1);

    return () => {
      segmentRef.current?.stop();
    };
  }, [zoom]);

  const imageScale = zoom.interpolate({
    inputRange: [0, 1],
    outputRange: [MIN_SCALE, MAX_SCALE],
    extrapolate: 'extend',
  });

  return (
    <Animated.Image
      source={COW_IMAGE}
      style={[
        styles.cowImage,
        {
          transform: [{ scale: imageScale }],
        },
      ]}
      resizeMode="contain"
    />
  );
}

const styles = StyleSheet.create({
  cowImage: {
    width: 340,
    height: 300,
    alignSelf: 'center',
    marginBottom: 8,
  },
});
