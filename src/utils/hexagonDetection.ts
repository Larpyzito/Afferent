import {Platform} from 'react-native';

/**
 * Hexagon DSP capability information
 */
export interface HexagonInfo {
  version: string;
  soc: string;
  supported: boolean;
}

/**
 * Known Qualcomm SoCs with Hexagon HTP support
 * Mapping from SoC model/codename to Hexagon architecture version
 */
const KNOWN_HEXAGON_SOCS: Record<string, string> = {
  // Snapdragon 8 Gen 3
  SM8650: 'v75',
  pineapple: 'v75',
  // Snapdragon 8 Gen 2
  SM8550: 'v73',
  kalama: 'v73',
  // Snapdragon 8+ Gen 1 / 8 Gen 1
  SM8475: 'v69',
  SM8450: 'v69',
  taro: 'v69',
  // Snapdragon 7+ Gen 3
  SM7675: 'v73',
  // Snapdragon 8s Gen 3
  SM8635: 'v73',
  // Snapdragon 8 Elite
  SM8750: 'v79',
  sun: 'v79',
};

/**
 * Detect Hexagon DSP support and version based on SoC information
 * @param socIdentifier - SoC model name or hardware codename
 * @returns Promise<HexagonInfo[]> List of detected/supported Hexagon architectures
 */
export async function getHexagonInfo(
  socIdentifier?: string,
): Promise<HexagonInfo[]> {
  if (Platform.OS !== 'android' || !socIdentifier) {
    return [];
  }

  const normalizedId = socIdentifier.trim();
  const htpVersion = KNOWN_HEXAGON_SOCS[normalizedId];

  if (htpVersion) {
    return [
      {
        version: htpVersion,
        soc: normalizedId,
        supported: true,
      },
    ];
  }

  // Generic check for Snapdragon 8 series (usually has HTP)
  if (normalizedId.match(/SM8\d{3}/i) || normalizedId.toLowerCase().includes('snapdragon 8')) {
     return [
      {
        version: 'v69+',
        soc: normalizedId,
        supported: true,
      },
    ];
  }

  return [];
}
