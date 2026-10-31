using BranchLens.Analysis.TypeScript;
using FluentAssertions;
using Xunit;

namespace BranchLens.Tests;

public class TypeScriptSyntaxAnalyzerTests
{
    [Fact]
    public void ShouldExtractAngularComponentWithInjectAndConstructorDependencies()
    {
        var code = """
        import { Component, inject } from '@angular/core';
        import { CommonModule } from '@angular/common';
        import { Router } from '@angular/router';
        import { OrderService } from '../services/order.service';
        import { OrderItemComponent } from './order-item.component';

        @Component({
          selector: 'app-order-list',
          standalone: true,
          imports: [CommonModule, OrderItemComponent],
          templateUrl: './order-list.component.html',
          styleUrls: ['./order-list.component.scss']
        })
        export class OrderListComponent {
          private orderService = inject(OrderService);

          constructor(private router: Router) {}

          loadOrders() {
            this.orderService.fetchOrders();
          }

          viewDetails(id: string) {
            this.router.navigate(['/orders', id]);
          }
        }
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/app/orders/order-list.component.ts", code);

        parsed.AngularClasses.Should().HaveCount(1);
        var comp = parsed.AngularClasses[0];
        comp.Name.Should().Be("OrderListComponent");
        comp.Role.Should().Be(AngularRole.Component);
        comp.ComponentMetadata.Should().NotBeNull();
        comp.ComponentMetadata!.Selector.Should().Be("app-order-list");
        comp.ComponentMetadata.TemplateUrl.Should().Be("./order-list.component.html");
        comp.ComponentMetadata.StyleUrls.Should().Contain("./order-list.component.scss");
        comp.ComponentMetadata.IsStandalone.Should().BeTrue();
        comp.ComponentMetadata.ImportedComponentNames.Should().Contain("OrderItemComponent");

        // Dependencies
        comp.InjectedServiceNames.Should().Contain("OrderService");
        comp.InjectedServiceNames.Should().Contain("Router");

        // Methods & calls
        comp.Methods.Should().Contain(m => m.Name == "loadOrders");
        var loadMethod = comp.Methods.First(m => m.Name == "loadOrders");
        loadMethod.InvokedServiceNames.Should().Contain("OrderService");

        // Endpoints extracted for Route Map
        parsed.Endpoints.Should().NotBeEmpty();
        parsed.Endpoints.Should().Contain(e => e.ControllerName == "OrderListComponent" && e.ActionName == "loadOrders");
    }

    [Fact]
    public void ShouldExtractAngularRoutesAndHttpClientCalls()
    {
        var serviceCode = """
        import { Injectable, inject } from '@angular/core';
        import { HttpClient } from '@angular/common/http';
        import { Observable } from 'rxjs';

        export interface Order {
          id: string;
          total: number;
        }

        @Injectable({
          providedIn: 'root'
        })
        export class OrderService {
          private http = inject(HttpClient);

          getOrders(): Observable<Order[]> {
            return this.http.get<Order[]>('/api/v1/orders');
          }

          createOrder(order: Order): Observable<Order> {
            return this.http.post<Order>('/api/v1/orders', order);
          }
        }
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/app/services/order.service.ts", serviceCode);

        parsed.AngularClasses.Should().HaveCount(1);
        var svc = parsed.AngularClasses[0];
        svc.Name.Should().Be("OrderService");
        svc.Role.Should().Be(AngularRole.Service);
        svc.InjectedServiceNames.Should().Contain("HttpClient");

        // Endpoints generated for route map
        parsed.Endpoints.Should().HaveCount(2);
        parsed.Endpoints.Should().Contain(e => e.HttpVerb == "GET" && e.RouteTemplate == "/api/v1/orders");
        parsed.Endpoints.Should().Contain(e => e.HttpVerb == "POST" && e.RouteTemplate == "/api/v1/orders");
    }

    [Fact]
    public void ShouldExtractAngularRoutesFile()
    {
        var routesCode = """
        import { Routes } from '@angular/router';
        import { OrderListComponent } from './orders/order-list.component';
        import { OrderDetailsComponent } from './orders/order-details.component';

        export const routes: Routes = [
          { path: 'orders', component: OrderListComponent },
          { path: 'orders/:id', component: OrderDetailsComponent }
        ];
        """;

        var analyzer = new TypeScriptSyntaxAnalyzer();
        var parsed = analyzer.Parse("src/app/app.routes.ts", routesCode);

        parsed.AngularRoutes.Should().HaveCount(2);
        parsed.AngularRoutes.Should().Contain(r => r.Path == "orders" && r.ComponentName == "OrderListComponent");
        parsed.AngularRoutes.Should().Contain(r => r.Path == "orders/:id" && r.ComponentName == "OrderDetailsComponent");

        parsed.Endpoints.Should().HaveCount(2);
        parsed.Endpoints.Should().Contain(e => e.HttpVerb == "PAGE" && e.RouteTemplate == "/orders" && e.ControllerName == "OrderListComponent");
        parsed.Endpoints.Should().Contain(e => e.HttpVerb == "PAGE" && e.RouteTemplate == "/orders/:id" && e.ControllerName == "OrderDetailsComponent");
    }
}
