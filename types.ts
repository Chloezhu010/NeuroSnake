export enum Direction {
  UP = 'UP',
  DOWN = 'DOWN',
  LEFT = 'LEFT',
  RIGHT = 'RIGHT',
}

export interface Point {
  x: number;
  y: number;
}

export enum GameStatus {
  IDLE = 'IDLE',
  LOADING_MODEL = 'LOADING_MODEL',
  PLAYING = 'PLAYING',
  GAME_OVER = 'GAME_OVER',
}

export interface GestureResult {
  direction: Direction | null;
  confidence: number;
  landmarks?: any[]; // Using any[] to avoid deep MediaPipe type dependencies in UI
}