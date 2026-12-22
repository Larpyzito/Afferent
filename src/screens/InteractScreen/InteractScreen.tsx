import React, {useState, useCallback, useEffect, useRef} from 'react';
import {
  View,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
  Text as RNText,
} from 'react-native';
import {observer} from 'mobx-react';
import {useTheme} from '../../hooks';
import {modelStore, chatSessionStore, palStore} from '../../store';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useFrameCallback,
  withSpring,
  withTiming,
  runOnJS,
} from 'react-native-reanimated';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import {XIcon, RefreshIcon} from '../../assets/icons';

const {width: SCREEN_WIDTH, height: SCREEN_HEIGHT} = Dimensions.get('window');

// Physics constants
const GRAVITY = 0.5;
const FRICTION = 0.98;
const BOUNCE = 0.7;
const ITERATIONS = 5;

interface Point {
  x: Reanimated.SharedValue<number>;
  y: Reanimated.SharedValue<number>;
  oldX: Reanimated.SharedValue<number>;
  oldY: Reanimated.SharedValue<number>;
  isPinned: boolean;
}

interface Stick {
  p1: Point;
  p2: Point;
  length: number;
}

export const InteractScreen: React.FC = observer(() => {
  const theme = useTheme();
  const [reaction, setReaction] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // Point creation helper
  const createPoint = (x: number, y: number, isPinned = false): Point => ({
    x: useSharedValue(x),
    y: useSharedValue(y),
    oldX: useSharedValue(x),
    oldY: useSharedValue(y),
    isPinned,
  });

  // Stickman structure
  const head = createPoint(SCREEN_WIDTH / 2, 200);
  const chest = createPoint(SCREEN_WIDTH / 2, 250);
  const leftHand = createPoint(SCREEN_WIDTH / 2 - 50, 250);
  const rightHand = createPoint(SCREEN_WIDTH / 2 + 50, 250);
  const leftFoot = createPoint(SCREEN_WIDTH / 2 - 30, 350);
  const rightFoot = createPoint(SCREEN_WIDTH / 2 + 30, 350);

  const points = [head, chest, leftHand, rightHand, leftFoot, rightFoot];

  const sticks: Stick[] = [
    {p1: head, p2: chest, length: 50},
    {p1: chest, p2: leftHand, length: 60},
    {p1: chest, p2: rightHand, length: 60},
    {p1: chest, p2: leftFoot, length: 100},
    {p1: chest, p2: rightFoot, length: 100},
    {p1: leftFoot, p2: rightFoot, length: 60}, // Pelvis stability
  ];

  const draggingPoint = useSharedValue<number | null>(null);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);

  const triggerReaction = useCallback(async (action: string) => {
    if (isGenerating || !modelStore.engine) return;

    setIsGenerating(true);
    try {
      const activePalId = chatSessionStore.activePalId;
      const pal = activePalId ? palStore.pals.find(p => p.id === activePalId) : null;
      const palName = pal?.name || "Kit";

      const prompt = `System: You are ${palName}. The user is playing with you in a physical sandbox.
Action: The user just ${action}.
Task: Give a very short, 1-sentence reaction (max 10 words). Keep your persona.
Response:`;

      const result = await modelStore.engine.completion({
        prompt,
        n_predict: 30,
        temperature: 0.8,
        stop: ["\n", "User:", "System:"],
      } as any);

      setReaction(result.text.trim());
      // Hide reaction after 4 seconds
      setTimeout(() => setReaction(null), 4000);
    } catch (e) {
      console.error("Interact reaction error:", e);
    } finally {
      setIsGenerating(false);
    }
  }, [isGenerating]);

  // Physics Loop
  useFrameCallback(() => {
    "worklet";

    // Update points
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (draggingPoint.value === i) {
        p.oldX.value = p.x.value;
        p.oldY.value = p.y.value;
        p.x.value = dragX.value;
        p.y.value = dragY.value;
        continue;
      }

      const vx = (p.x.value - p.oldX.value) * FRICTION;
      const vy = (p.y.value - p.oldY.value) * FRICTION;

      p.oldX.value = p.x.value;
      p.oldY.value = p.y.value;
      p.x.value += vx;
      p.y.value += vy;
      p.y.value += GRAVITY;

      // Screen constraints
      if (p.x.value > SCREEN_WIDTH) {
        p.x.value = SCREEN_WIDTH;
        p.oldX.value = p.x.value + vx * BOUNCE;
      } else if (p.x.value < 0) {
        p.x.value = 0;
        p.oldX.value = p.x.value + vx * BOUNCE;
      }

      if (p.y.value > SCREEN_HEIGHT - 100) {
        p.y.value = SCREEN_HEIGHT - 100;
        p.oldY.value = p.y.value + vy * BOUNCE;
      } else if (p.y.value < 0) {
        p.y.value = 0;
        p.oldY.value = p.y.value + vy * BOUNCE;
      }
    }

    // Constraints
    for (let j = 0; j < ITERATIONS; j++) {
      for (const s of sticks) {
        const dx = s.p2.x.value - s.p1.x.value;
        const dy = s.p2.y.value - s.p1.y.value;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const difference = s.length - distance;
        const percent = difference / distance / 2;
        const offsetX = dx * percent;
        const offsetY = dy * percent;

        s.p1.x.value -= offsetX;
        s.p1.y.value -= offsetY;
        s.p2.x.value += offsetX;
        s.p2.y.value += offsetY;
      }
    }
  });

  // Gestures
  const panGesture = Gesture.Pan()
    .onStart((e) => {
      // Find closest point
      let minDist = 50;
      let closestIdx = -1;
      for (let i = 0; i < points.length; i++) {
        const d = Math.sqrt(
          Math.pow(points[i].x.value - e.x, 2) +
          Math.pow(points[i].y.value - e.y, 2)
        );
        if (d < minDist) {
          minDist = d;
          closestIdx = i;
        }
      }
      if (closestIdx !== -1) {
        draggingPoint.value = closestIdx;
        dragX.value = e.x;
        dragY.value = e.y;
        if (closestIdx === 0) {
          runOnJS(triggerReaction)("lifted you by the head");
        } else {
          runOnJS(triggerReaction)("grabbed your limb");
        }
      }
    })
    .onUpdate((e) => {
      if (draggingPoint.value !== null) {
        dragX.value = e.x;
        dragY.value = e.y;
      }
    })
    .onEnd(() => {
      if (draggingPoint.value !== null) {
        runOnJS(triggerReaction)("threw you!");
      }
      draggingPoint.value = null;
    });

  const tapGesture = Gesture.Tap().onEnd((e) => {
     // Check if tapped head
     const d = Math.sqrt(
        Math.pow(head.x.value - e.x, 2) +
        Math.pow(head.y.value - e.y, 2)
      );
      if (d < 40) {
        runOnJS(triggerReaction)("patted your head");
      }
  });

  const resetStickman = () => {
    head.x.value = SCREEN_WIDTH / 2;
    head.y.value = 200;
    chest.x.value = SCREEN_WIDTH / 2;
    chest.y.value = 250;
    leftHand.x.value = SCREEN_WIDTH / 2 - 50;
    leftHand.y.value = 250;
    rightHand.x.value = SCREEN_WIDTH / 2 + 50;
    rightHand.y.value = 250;
    leftFoot.x.value = SCREEN_WIDTH / 2 - 30;
    leftFoot.y.value = 350;
    rightFoot.x.value = SCREEN_WIDTH / 2 + 30;
    rightFoot.y.value = 350;
    points.forEach(p => {
        p.oldX.value = p.x.value;
        p.oldY.value = p.y.value;
    });
    setReaction("Whew! Back in position.");
    setTimeout(() => setReaction(null), 3000);
  };

  const animatedStyles = points.map((p, i) => useAnimatedStyle(() => ({
    transform: [
      {translateX: p.x.value - (i === 0 ? 25 : 5)},
      {translateY: p.y.value - (i === 0 ? 25 : 5)},
    ],
  })));

  const bubbleStyle = useAnimatedStyle(() => ({
    transform: [
        {translateX: head.x.value - 60},
        {translateY: head.y.value - 100},
    ],
    opacity: reaction ? withTiming(1) : withTiming(0),
  }));

  const renderStick = (s: Stick, index: number) => {
    const stickStyle = useAnimatedStyle(() => {
      const dx = s.p2.x.value - s.p1.x.value;
      const dy = s.p2.y.value - s.p1.y.value;
      const angle = Math.atan2(dy, dx);
      const dist = Math.sqrt(dx * dx + dy * dy);
      return {
        width: dist,
        left: s.p1.x.value,
        top: s.p1.y.value,
        transform: [
          {rotate: `${angle}rad`},
          {translateX: 0},
          {translateY: 0},
        ],
      };
    });
    return <Reanimated.View key={index} style={[styles.stick, stickStyle]} />;
  };

  return (
    <GestureHandlerRootView style={styles.container}>
      <View style={styles.background}>
        <RNText style={styles.title}>Stickman Sandbox</RNText>
        <RNText style={styles.subtitle}>Drag to throw, Tap head to pet</RNText>
      </View>

      <GestureDetector gesture={Gesture.Race(panGesture, tapGesture)}>
        <View style={StyleSheet.absoluteFill}>
          {sticks.map(renderStick)}

          <Reanimated.View style={[styles.head, animatedStyles[0]]}>
             <RNText style={{fontSize: 30}}>😊</RNText>
          </Reanimated.View>

          {points.slice(1).map((_, i) => (
            <Reanimated.View key={i} style={[styles.point, animatedStyles[i+1]]} />
          ))}

          <Reanimated.View style={[styles.bubble, bubbleStyle]}>
             <RNText style={styles.bubbleText}>{reaction}</RNText>
          </Reanimated.View>
        </View>
      </GestureDetector>

      <View style={styles.controls}>
        <TouchableOpacity style={styles.button} onPress={resetStickman}>
           <RefreshIcon stroke="white" />
        </TouchableOpacity>
      </View>

      {!modelStore.engine && (
        <View style={styles.warning}>
           <RNText style={styles.warningText}>Load a model to hear him speak!</RNText>
        </View>
      )}
    </GestureHandlerRootView>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f0f0f0',
  },
  background: {
    padding: 20,
    alignItems: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
  },
  head: {
    position: 'absolute',
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  point: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#333',
    zIndex: 5,
  },
  stick: {
    position: 'absolute',
    height: 4,
    backgroundColor: '#333',
    transformOrigin: '0% 50%',
  },
  bubble: {
    position: 'absolute',
    padding: 10,
    backgroundColor: 'white',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#ccc',
    width: 120,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 5,
  },
  bubbleText: {
    fontSize: 12,
    textAlign: 'center',
    color: '#333',
  },
  controls: {
    position: 'absolute',
    bottom: 20,
    right: 20,
  },
  button: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 5,
  },
  warning: {
    position: 'absolute',
    bottom: 80,
    width: '100%',
    alignItems: 'center',
  },
  warningText: {
    color: '#ff4444',
    fontWeight: 'bold',
    backgroundColor: 'rgba(255,255,255,0.8)',
    padding: 5,
    borderRadius: 5,
  }
});
