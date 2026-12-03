"use client";

import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

const ORIGIN_COLOR = "#0e9f9a";
const MID_COLOR = "#d98e04";
const DEST_COLORS = ["#d1445a", "#7357e8", "#2f55f5"];

type GraphNode = {
  position: [number, number, number];
  color: string;
  radius: number;
  halo: boolean;
};

function buildGraph() {
  let seed = 1337;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const nodes: GraphNode[] = [
    { position: [0, 0, 0], color: ORIGIN_COLOR, radius: 0.13, halo: true },
  ];

  const innerCount = 8;
  for (let i = 0; i < innerCount; i += 1) {
    const angle = (i / innerCount) * Math.PI * 2;
    const radius = 1.55 + random() * 0.2;
    nodes.push({
      position: [
        Math.cos(angle) * radius,
        Math.sin(angle) * radius * 0.82,
        (random() - 0.5) * 0.9,
      ],
      color: MID_COLOR,
      radius: 0.075 + random() * 0.025,
      halo: false,
    });
  }

  const outerCount = 14;
  for (let i = 0; i < outerCount; i += 1) {
    const angle = (i / outerCount) * Math.PI * 2 + 0.12;
    const radius = 2.7 + random() * 0.45;
    const color =
      i % 4 === 0
        ? DEST_COLORS[i % DEST_COLORS.length]
        : i % 3 === 0
          ? MID_COLOR
          : "#8b93a3";
    nodes.push({
      position: [
        Math.cos(angle) * radius,
        Math.sin(angle) * radius * 0.78,
        (random() - 0.5) * 1.6,
      ],
      color,
      radius: 0.055 + random() * 0.03,
      halo: i % 4 === 0,
    });
  }

  const edges: Array<[number, number]> = [];
  const outerStart = innerCount + 1;
  for (let i = 1; i <= innerCount; i += 1) {
    const firstOuter = (i - 1) * 2 % outerCount;
    const secondOuter = (i * 3 + 1) % outerCount;
    edges.push([0, i]);
    edges.push([i, i === innerCount ? 1 : i + 1]);
    edges.push([i, outerStart + firstOuter]);
    edges.push([i, outerStart + secondOuter]);
  }
  edges.push([1, 5], [3, 7], [2, 6]);

  const lineGeometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  for (const [from, to] of edges) {
    positions.push(...nodes[from].position, ...nodes[to].position);
  }
  lineGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );

  return { nodes, lineGeometry };
}

function Graph() {
  const group = useRef<THREE.Group>(null);
  const { nodes, lineGeometry } = useMemo(() => buildGraph(), []);

  useFrame((state, delta) => {
    const node = group.current;
    if (!node) return;
    node.rotation.y += delta * 0.1;
    node.rotation.x = Math.sin(state.clock.elapsedTime * 0.16) * 0.08;
  });

  return (
    <group ref={group}>
      <lineSegments geometry={lineGeometry}>
        <lineBasicMaterial color="#b9bfca" transparent opacity={0.5} />
      </lineSegments>

      {nodes.map((node, index) => (
        <group key={index} position={node.position}>
          {node.halo && (
            <mesh scale={2.6}>
              <sphereGeometry args={[node.radius, 16, 16]} />
              <meshBasicMaterial color={node.color} transparent opacity={0.14} />
            </mesh>
          )}
          <mesh>
            <sphereGeometry args={[node.radius, 20, 20]} />
            <meshBasicMaterial color={node.color} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function NetworkScene() {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, 6.2], fov: 45 }}
      gl={{ antialias: true, alpha: true }}
      style={{ width: "100%", height: "100%" }}
      aria-hidden="true"
    >
      <Graph />
    </Canvas>
  );
}
