using BranchLens.Analysis.TypeScript;
using FluentAssertions;
using Xunit;

namespace BranchLens.Tests;

public class TypeScriptSyntaxAnalyzerTests
{
    [Fact]
    public void ShouldExtractReactFunctionalComponentWithJsxChildrenHooksAndContext()
    {
        var code = """
        import React, { useContext, useState } from 'react';
        import { useOrders } from '../hooks/useOrders';
        import { AuthContext } from '../context/AuthContext';
        import { OrderItem } from './OrderItem';
        import './OrderList.module.css';

        export interface OrderListProps {
          customerId: string;
        }

        export const OrderList: React.FC<OrderListProps> = ({ customerId }) => {
          const { user } = useContext(AuthContext);
          const { orders, loading } = useOrders(customerId);
          const [selectedId, setSelectedId] = useState<string | null>(null);

          if (loading) return <div>Loading...</div>;

          return (
            <section className="order-list">
              {orders.map(order => (
                <OrderItem key={order.id} order={order} onSelect={() => setSelectedId(order.id)} />
              ))}
            </section>
          );
        };
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/components/OrderList.tsx", code);

        parsed.Imports.Should().Contain(i => i.RawModuleSpecifier == "../hooks/useOrders" && i.ImportedNames.Contains("useOrders"));
        parsed.Imports.Should().Contain(i => i.RawModuleSpecifier == "./OrderList.module.css");

        parsed.ReactSymbols.Should().ContainSingle(s => s.Name == "OrderList");
        var comp = parsed.ReactSymbols.First(s => s.Name == "OrderList");
        comp.Role.Should().Be(ReactRole.Component);
        comp.RenderedComponents.Should().Contain(c => c.Name == "OrderItem");
        comp.UsedHooks.Should().Contain(h => h.Name == "useOrders");
        comp.UsedContexts.Should().Contain(c => c.Name == "AuthContext");

        parsed.Endpoints.Should().Contain(e => e.ControllerName == "OrderList");
    }

    [Fact]
    public void ShouldExtractReactCustomHookWithFetchAndAxiosCalls()
    {
        var hookCode = """
        import { useState, useEffect } from 'react';
        import axios from 'axios';

        export interface Order {
          id: string;
          total: number;
        }

        export function useOrders(customerId: string) {
          const [orders, setOrders] = useState<Order[]>([]);

          useEffect(() => {
            fetch(`/api/v1/orders?customer=${customerId}`)
              .then(r => r.json())
              .then(setOrders);
          }, [customerId]);

          const createOrder = async (order: Order) => {
            return axios.post('/api/v1/orders', order);
          };

          return { orders, createOrder };
        }
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/hooks/useOrders.ts", hookCode);

        parsed.ReactSymbols.Should().ContainSingle(s => s.Name == "useOrders");
        var hook = parsed.ReactSymbols.First(s => s.Name == "useOrders");
        hook.Role.Should().Be(ReactRole.Hook);
        hook.HttpCalls.Should().HaveCount(2);
        hook.HttpCalls.Should().Contain(c => c.Method == "GET" && c.Url.StartsWith("/api/v1/orders"));
        hook.HttpCalls.Should().Contain(c => c.Method == "POST" && c.Url == "/api/v1/orders");

        parsed.Endpoints.Should().Contain(e => e.ControllerName == "useOrders" && e.RouteTemplate.StartsWith("/api/v1/orders"));
    }

    [Fact]
    public void ShouldExtractReactRouterJsxAndObjectRoutes()
    {
        var routerCode = """
        import React from 'react';
        import { Routes, Route } from 'react-router-dom';
        import OrderList from './pages/OrderList';
        import OrderDetails from './pages/OrderDetails';

        export function AppRoutes() {
          return (
            <Routes>
              <Route path="/orders" element={<OrderList />} />
              <Route path="/orders/:id" element={<OrderDetails />} />
            </Routes>
          );
        }
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/AppRoutes.tsx", routerCode);

        parsed.ReactRoutes.Should().HaveCount(2);
        parsed.ReactRoutes.Should().Contain(r => r.Path == "/orders" && r.ComponentName == "OrderList");
        parsed.ReactRoutes.Should().Contain(r => r.Path == "/orders/:id" && r.ComponentName == "OrderDetails");

        parsed.Endpoints.Should().Contain(e => e.HttpVerb == "PAGE" && e.RouteTemplate == "/orders" && e.ControllerName == "OrderList");
        parsed.Endpoints.Should().Contain(e => e.HttpVerb == "PAGE" && e.RouteTemplate == "/orders/:id" && e.ControllerName == "OrderDetails");
    }

    [Fact]
    public void ShouldExtractArrowImplicitReturnComponentAndCreateContext()
    {
        var code = """
        import React, { createContext } from 'react';
        import { Badge } from './Badge';

        export const ThemeContext = createContext('dark');

        const StatusCard = ({ title }: { title: string }) => (
          <div>
            <Badge label={title} />
          </div>
        );

        export default StatusCard;
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/components/StatusCard.jsx", code);

        parsed.ReactSymbols.Should().Contain(s => s.Name == "ThemeContext" && s.Role == ReactRole.Context);
        var card = parsed.ReactSymbols.FirstOrDefault(s => s.Name == "StatusCard");
        card.Should().NotBeNull();
        card!.Role.Should().Be(ReactRole.Component);
        card.IsDefaultExport.Should().BeTrue();
        card.RenderedComponents.Should().Contain(c => c.Name == "Badge");
    }
}
