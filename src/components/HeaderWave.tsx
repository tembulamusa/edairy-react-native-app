import React from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme/designTokens';

type Props = {
  color?: string;
  height?: number;
};

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/** Organic curved bottom edge for the blue app header. */
export default function HeaderWave({
  color = colors.headerBlue,
  height = 28,
}: Props) {
  return (
    <View style={[styles.wrap, { height }]} pointerEvents="none">
      <Svg
        width={SCREEN_WIDTH}
        height={height}
        viewBox={`0 0 ${SCREEN_WIDTH} ${height}`}
        preserveAspectRatio="none"
      >
        <Path
          d={`M0 0 H${SCREEN_WIDTH} V${height * 0.35} Q${SCREEN_WIDTH * 0.72} ${height * 1.05} ${SCREEN_WIDTH * 0.5} ${height * 0.55} Q${SCREEN_WIDTH * 0.22} ${height * 0.05} 0 ${height * 0.75} Z`}
          fill={color}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    marginBottom: -1,
  },
});
