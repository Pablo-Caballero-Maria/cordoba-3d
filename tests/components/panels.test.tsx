import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountPanel } from "@/components/panels/AccountPanel";
import { BuildingPanel } from "@/components/panels/BuildingPanel";
import { PlacePanel } from "@/components/panels/PlacePanel";
import { RoutesPanel } from "@/components/panels/RoutesPanel";
import { SearchPanel } from "@/components/panels/SearchPanel";
import { SettingsPanel } from "@/components/panels/SettingsPanel";
import { StopPanel } from "@/components/panels/StopPanel";
import { WherePlate } from "@/components/hud/WherePlate";
import { StartScreen } from "@/components/game/StartScreen";
import type { GameData } from "@/engine/data";
import type { Game, Status } from "@/engine/game";
import { emptyProgress } from "@/lib/game/progress";
import { ROUTES } from "@/lib/game/routes";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";
import { useSettings } from "@/stores/settings";
import { info, places, readNetwork, transit } from "../world";

const walk = readNetwork("walk");
const data = { info, places, transit, walk, drive: walk, bridges: [], landmarks: [] } as GameData;
const status: Status = {
  x: 8, z: -742, mode: "walk", speed: 0, up: 0, altitude: 100, hour: 9.5, lead: null, travelled: 0, readiness: 1,
}; // prettier-ignore

/** What the interface asks of the engine. */
const engine = () => ({
  guideTo: vi.fn(() => true),
  go: vi.fn(),
  clearPick: vi.fn(),
  player: { mode: "walk" },
  day: "workday",
  localHour: 9.5,
});
let game: ReturnType<typeof engine>;

function show(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    user: userEvent.setup(),
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

const answers = (routes: Record<string, unknown>) =>
  vi.stubGlobal("fetch", async (url: string) => {
    const known = Object.keys(routes).find((path) => String(url).split("?")[0].endsWith(path));
    return known ? Response.json(routes[known]) : new Response("{}", { status: 404 });
  });

beforeEach(() => {
  game = engine();
  useGame.setState({
    ...useGame.getInitialState(),
    game: game as unknown as Game,
    data,
    status,
    playing: true,
  });
  useProgress.setState({ progress: emptyProgress() });
  useSettings.setState(useSettings.getInitialState());
});
afterEach(() => vi.unstubAllGlobals());

describe("the search", () => {
  it("still finds places when the streets can't be downloaded", async () => {
    answers({});
    const { user } = show(<SearchPanel />);
    await user.type(screen.getByRole("searchbox"), "puente romano");
    expect((await screen.findAllByText(/Puente Romano/)).length).toBeGreaterThan(0);
  });

  it("shows what is near before writing anything", async () => {
    answers({ "streets.json": [] });
    show(<SearchPanel />);
    expect(screen.getByText("Cerca de ti")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(5);
  });

  it("finds a street and takes the player there", async () => {
    answers({ "streets.json": [["Calle Cairuán", -380, -300]] });
    const { user } = show(<SearchPanel />);
    await user.type(screen.getByRole("searchbox"), "cairuan");
    await user.click(await screen.findByRole("button", { name: "Llévame a Calle Cairuán" }));
    expect(game.guideTo).toHaveBeenCalledWith(expect.objectContaining({ name: "Calle Cairuán" }));
    await user.click(screen.getByRole("button", { name: "Viajar a Calle Cairuán" }));
    expect(game.go).toHaveBeenCalledWith(expect.objectContaining({ mode: "walk", up: 0 }));
  });

  it("says so when there is nothing", async () => {
    answers({ "streets.json": [] });
    const { user } = show(<SearchPanel />);
    await user.type(screen.getByRole("searchbox"), "torre eiffel");
    expect(await screen.findByText(/Nada con ese nombre/)).toBeInTheDocument();
  });
});

describe("a place", () => {
  const mosque = places.find(({ id }) => id === "la-mezquita-catedral")!;

  it("tells its story, with the author of the picture", () => {
    show(<PlacePanel id={mosque.id} />);
    const dialog = screen.getByRole("dialog", { name: mosque.name });
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", mosque.image);
    expect(dialog).toHaveTextContent(mosque.credit!);
    expect(dialog).toHaveTextContent("Sin descubrir");
  });

  it("changes when it has been discovered", () => {
    useProgress.getState().discover(mosque, places);
    show(<PlacePanel id={mosque.id} />);
    expect(screen.getByText("Descubierto")).toBeInTheDocument();
  });

  it("closes with Escape", async () => {
    useGame.getState().open({ kind: "place", id: mosque.id });
    const { user } = show(<PlacePanel id={mosque.id} />);
    await user.keyboard("{Escape}");
    expect(useGame.getState().panel).toBeNull();
  });
});

describe("the routes", () => {
  it("guide to the first stop that is missing", async () => {
    const [route] = ROUTES;
    useProgress.getState().discover(
      places.find(({ id }) => id === route.stops[0])!,
      places,
    );
    const { user } = show(<RoutesPanel />);
    await user.click(screen.getByText(route.name));
    await user.click(screen.getByRole("button", { name: `Seguir · +${route.points}` }));
    expect(useGame.getState().goal).toMatchObject({ place: route.stops[1], route: route.id });
  });
});

describe("a building", () => {
  it("shows what the cadastre knows", () => {
    show(<BuildingPanel owner={["4343901UG4944S", "residential", 1923, 6, 3, ""]} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("1923");
    expect(dialog).toHaveTextContent("4343901UG4944S");
  });
});

describe("a bus stop", () => {
  it("announces the next buses", () => {
    show(<StopPanel stop={transit.patterns[0].stops[0]} />);
    expect(screen.getByRole("dialog")).toHaveTextContent(transit.stops[transit.patterns[0].stops[0]][0]);
  });
});

describe("the settings", () => {
  it("change the game at once", async () => {
    const { user } = show(<SettingsPanel />);
    await user.click(screen.getByRole("switch", { name: /sonido/i }));
    expect(useSettings.getState().sound).toBe(true);
  });
});

describe("the account", () => {
  it("explains itself when there are no accounts", async () => {
    answers({ "/api/account": { enabled: false, username: null, progress: null } });
    show(<AccountPanel />);
    expect(await screen.findByText(/no están disponibles/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Usuario")).toBeNull();
  });

  it("checks the form before sending it", async () => {
    answers({ "/api/account": { enabled: true, username: null, progress: null } });
    const { user } = show(<AccountPanel />);
    await user.click(await screen.findByRole("button", { name: "Crear una cuenta" }));
    await user.type(screen.getByLabelText("Usuario"), "ab");
    await user.type(screen.getByLabelText("Contraseña"), "corta");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
    expect((await screen.findAllByRole("alert")).map((alert) => alert.textContent)).toEqual([
      "El nombre de usuario debe tener entre 3 y 30 caracteres.",
      "La contraseña debe tener al menos 8 caracteres.",
    ]);
  });
});

describe("the plate", () => {
  it("says where and when", () => {
    useGame.setState({ street: "Calle Cairuán" });
    show(<WherePlate />);
    expect(screen.getByText("Calle Cairuán")).toBeInTheDocument();
    expect(screen.getByText(/09:30/)).toBeInTheDocument();
  });
});

describe("the title", () => {
  it("lets the player in once the city is up", async () => {
    useGame.setState({ playing: false, status: null });
    const { user, rerender } = show(<StartScreen />);
    expect(screen.getByRole("status")).toHaveTextContent("Levantando la ciudad");
    useGame.setState({ status });
    rerender(<StartScreen />);
    await user.click(await screen.findByRole("button", { name: /Entrar en la ciudad/ }));
    expect(game.go).toHaveBeenCalled();
    expect(useGame.getState().playing).toBe(true);
  });

  it("explains a failure", () => {
    useGame.setState({ playing: false, game: null, failed: "WebGL" });
    show(<StartScreen />);
    expect(screen.getByRole("button", { name: /Volver a intentarlo/ })).toBeInTheDocument();
  });
});
